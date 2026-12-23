"""Build one row of features per customer from the monthly statements.

Run from the repo root:  python -m ml.amex.features

Numeric features: last, mean, std, min, max, and last minus first. Categorical features: last value and number of
distinct values. Plus the number of statements. "Last" and "first" are the values on the latest and earliest
statement, even when missing. Missing values stay missing, because LightGBM handles them itself.

Every feature uses only the customer's own statements, so nothing is fitted here. Only the train and validation
splits are built by default; the test split waits for the final evaluation.
"""
import argparse
import shutil
import time
from pathlib import Path

import numpy as np
import polars as pl

from ml.amex import schema as sc
from ml.amex.memory import GIB, MemoryTracker, require_free_memory
from ml.amex.splits import NAMES, load_splits

FEATURES_DIR = sc.PROCESSED_DIR / "features"
NUMERIC_STATS = ("last", "mean", "std", "min", "max", "last_minus_first")

# D_64, D_117 and D_126 have a real category "-1" (D_64 is stored as 0). LightGBM reads negative categories as missing,
# so every categorical code is shifted up by one.
CATEGORY_SHIFT = 1


def feature_columns(statement_columns) -> tuple[list[str], list[str]]:
    """Return (all feature names in order, the ones LightGBM must treat as categorical)."""
    numeric = [f"{c}_{stat}" for c in sc.numeric_features(statement_columns) for stat in NUMERIC_STATS]
    categorical = [f"{c}_last" for c in sc.CATEGORICAL]
    return [*numeric, *categorical, *(f"{c}_nunique" for c in sc.CATEGORICAL), "n_statements"], categorical


def aggregate(statements: pl.DataFrame) -> pl.DataFrame:
    """One row per customer_idx, in ascending order."""
    exprs = []
    for c in sc.numeric_features(statements.columns):
        x = pl.col(c)
        stats = {"last": x.last(), "mean": x.mean(), "std": x.std(), "min": x.min(), "max": x.max(),
                 "last_minus_first": x.last() - x.first()}
        exprs += [stats[s].cast(pl.Float32).alias(f"{c}_{s}") for s in NUMERIC_STATS]
    for c in sc.CATEGORICAL:
        exprs.append((pl.col(c).last() + CATEGORY_SHIFT).cast(pl.Int8).alias(f"{c}_last"))
        exprs.append(pl.col(c).drop_nulls().n_unique().cast(pl.Int8).alias(f"{c}_nunique"))
    exprs.append(pl.len().cast(pl.Int8).alias("n_statements"))
    names, _ = feature_columns(statements.columns)
    return (
        statements.sort(sc.IDX, sc.DATE, maintain_order=True)
        .group_by(sc.IDX, maintain_order=True)
        .agg(exprs)
        .select(sc.IDX, *names)
    )


def estimate_bytes(statement_columns, n_customers: int) -> int:
    """Uncompressed size: float32 numerics and int8 for the rest, plus customer_idx and target."""
    n_numeric = len(sc.numeric_features(statement_columns)) * len(NUMERIC_STATS)
    n_small = 2 * len(sc.CATEGORICAL) + 1
    return n_customers * (4 * n_numeric + n_small + 4 + 1)


def build(split_names, statements_dir: Path = sc.STATEMENTS_DIR, customers_path: Path = sc.CUSTOMERS_PARQUET,
          splits_dir: Path = sc.SPLITS_DIR, out_dir: Path = FEATURES_DIR) -> None:
    """Write out_dir/<split>/part-*.parquet, one statements part (about 16,000 customers) at a time."""
    ids = load_splits(splits_dir)
    customers = pl.read_parquet(customers_path, columns=[sc.IDX, sc.ID, sc.TARGET])
    wanted = {n: customers.filter(pl.col(sc.ID).is_in(ids[n])).select(sc.IDX, sc.TARGET) for n in split_names}
    parts = sorted(statements_dir.glob("*.parquet"))

    total = sum(w.height for w in wanted.values())
    size = estimate_bytes(pl.read_parquet_schema(parts[0]), total)
    print(f"Estimate for {total:,} customers: {size / GIB:.2f} GiB uncompressed", flush=True)
    if size > shutil.disk_usage(out_dir.anchor or ".").free:
        raise RuntimeError("Not enough free disk space for the feature table")

    tmp = {n: out_dir / f"{n}.tmp" for n in split_names}
    for folder in tmp.values():
        shutil.rmtree(folder, ignore_errors=True)
        folder.mkdir(parents=True)
    written = dict.fromkeys(split_names, 0)
    started = time.perf_counter()
    with MemoryTracker() as memory:
        for i, path in enumerate(parts):
            statements = pl.read_parquet(path)
            for name, keep in wanted.items():
                table = aggregate(statements.join(keep, on=sc.IDX, how="semi")).join(
                    keep, on=sc.IDX, how="left", maintain_order="left")
                if table.height:
                    table.write_parquet(tmp[name] / f"part-{i:04d}.parquet", compression="zstd")
                    written[name] += table.height
            peak, free = memory.lap()
            print(f"part {i:3d} | {sum(written.values()):>7,} customers | peak {peak:.2f} GiB | "
                  f"lowest free RAM {free:.2f} GiB | {time.perf_counter() - started:.0f} s", flush=True)
            require_free_memory()
    for name in split_names:
        if written[name] != len(ids[name]):
            raise ValueError(f"{name}: wrote {written[name]:,} customers, expected {len(ids[name]):,}")
        (out_dir / f"{name}.npy").unlink(missing_ok=True)
        shutil.rmtree(out_dir / name, ignore_errors=True)
        tmp[name].rename(out_dir / name)
        on_disk = sum(p.stat().st_size for p in (out_dir / name).glob("*.parquet")) / GIB
        print(f"{name}: {written[name]:,} customers, {on_disk:.2f} GiB on disk")


def _write_matrix(parts: list[Path], names: list[str], n_rows: int, path: Path) -> None:
    tmp = path.with_suffix(".tmp.npy")
    X = np.lib.format.open_memmap(tmp, mode="w+", dtype=np.float32, shape=(n_rows, len(names)))
    row = 0
    for part in parts:
        block = pl.read_parquet(part, columns=names).select(pl.all().cast(pl.Float32)).to_numpy()
        X[row:row + len(block)] = block
        row += len(block)
    X.flush()
    del X  # Windows cannot rename a file that is still mapped
    tmp.replace(path)


def load_matrix(split: str, features_dir: Path = FEATURES_DIR):
    """Return (X, y, customer_idx, feature names, categorical names).

    X is a read-only float32 matrix backed by a file on disk, so Windows can drop it from RAM when memory is short.
    The file is written on first use and reused until the features are rebuilt.
    """
    parts = sorted((features_dir / split).glob("*.parquet"))
    if not parts:
        raise FileNotFoundError(f"No features for '{split}'. Run: python -m ml.amex.features")
    names = [c for c in pl.read_parquet_schema(parts[0]) if c not in (sc.IDX, sc.TARGET)]
    index = pl.read_parquet(parts, columns=[sc.IDX, sc.TARGET])
    matrix = features_dir / f"{split}.npy"
    if not matrix.exists():
        _write_matrix(parts, names, index.height, matrix)
    X = np.load(matrix, mmap_mode="r")
    if X.shape != (index.height, len(names)):
        raise ValueError(f"{matrix} does not match the feature table. Delete it and run again.")
    return X, index[sc.TARGET].to_numpy(), index[sc.IDX].to_numpy(), names, [f"{c}_last" for c in sc.CATEGORICAL]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--splits", nargs="+", choices=NAMES, default=["train", "val"])
    args = parser.parse_args()
    require_free_memory()
    build(args.splits)


if __name__ == "__main__":
    main()
