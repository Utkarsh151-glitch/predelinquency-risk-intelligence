"""Build the GRU's input: left-padded sequences of up to 13 statements, stored as memory-mapped arrays.

Run from the repo root:  python -m ml.amex.sequences

Everything learned from data (which features to keep, which get a missing-value flag, and the scaling) comes from the
training split only and is saved in preprocess.json. The test split is not built here by default; it waits for the
final evaluation.

Channels per statement: scaled numeric features, missing-value flags, days since the previous statement, and position
from the end (1 = latest). Categorical features are stored as embedding indices.
"""
import argparse
import json
import shutil
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import polars as pl

from ml.amex import schema as sc
from ml.amex.memory import GIB, MemoryTracker, require_free_memory
from ml.amex.splits import NAMES, load_splits

SEQUENCES_DIR = sc.PROCESSED_DIR / "sequences"
STEPS = 13
MAX_MISSING = 0.90  # features missing more often than this are dropped
MIN_FLAG = 0.01  # features missing at least this often get a missing-value flag
CLIP_SD = 5.0
# A few extreme values inflate the standard deviation of some features up to 50 times, which would flatten their normal
# range to zero. The mean and standard deviation are therefore measured inside these percentiles of the train split.
TAILS = (0.001, 0.999)
GAP, POSITION = "days_since_previous", "position_from_end"

# Embedding indices: 0 = padding, 1 = missing, then the category codes from -1 upwards. "-1" keeps its own index
# (D_64 stores its "-1" as code 0), so it is never mixed up with missing.
PADDING, MISSING, CODE_SHIFT = 0, 1, 3
N_CODES = 11  # codes -1..7


def add_time_channels(df: pl.DataFrame) -> pl.DataFrame:
    """Expects statements sorted by customer and date. The first statement has no gap (missing)."""
    return df.with_columns(
        pl.col(sc.DATE).diff().over(sc.IDX).dt.total_days().cast(pl.Float32).alias(GAP),
        pl.int_range(pl.len(), 0, -1).over(sc.IDX).cast(pl.Float32).alias(POSITION),
    )


def fit(parts: list[Path], train: pl.DataFrame) -> dict:
    """Choose channels and measure scaling on the training customers, a few columns at a time."""
    numeric = sc.numeric_features(pl.read_parquet_schema(parts[0]))
    times = pl.concat([add_time_channels(pl.read_parquet(p, columns=[sc.IDX, sc.DATE])) for p in parts])
    times = times.join(train, on=sc.IDX, how="semi")
    missing, scale = {}, {}

    def measure(column: pl.Series) -> None:
        values = column.drop_nulls()
        inside = values.clip(values.quantile(TAILS[0]), values.quantile(TAILS[1]))
        scale[column.name] = [float(inside.mean()), float(inside.std()) or 1.0]

    for start in range(0, len(numeric), 16):
        require_free_memory()
        names = numeric[start:start + 16]
        block = pl.concat([pl.read_parquet(p, columns=[sc.IDX, *names]).join(train, on=sc.IDX, how="semi")
                           for p in parts])
        for c in names:
            missing[c] = block[c].null_count() / block.height
            if missing[c] <= MAX_MISSING:
                measure(block[c])
    for c in (GAP, POSITION):
        measure(times[c])
    kept = [c for c in numeric if missing[c] <= MAX_MISSING]
    return {"numeric": kept, "flags": [c for c in kept if missing[c] >= MIN_FLAG],
            "dropped": [c for c in numeric if missing[c] > MAX_MISSING], "time": [GAP, POSITION],
            "categorical": list(sc.CATEGORICAL), "scale": scale, "clip_sd": CLIP_SD}


def n_channels(prep: dict) -> int:
    return len(prep["numeric"]) + len(prep["flags"]) + len(prep["time"])


def transform(statements: pl.DataFrame, prep: dict) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Return (channels, categorical indices, lengths, customer_idx), one row per customer in ascending order."""
    df = add_time_channels(statements.sort(sc.IDX, sc.DATE, maintain_order=True))
    scaled = [((pl.col(c) - prep["scale"][c][0]) / prep["scale"][c][1]).clip(-prep["clip_sd"], prep["clip_sd"])
              .fill_null(0).cast(pl.Float32).alias(c) for c in (*prep["numeric"], *prep["time"])]
    flags = [pl.col(c).is_null().cast(pl.Float32).alias(f"{c}_missing") for c in prep["flags"]]
    n = len(prep["numeric"])
    values = df.select(*scaled[:n], *flags, *scaled[n:]).to_numpy()
    codes = df.select((pl.col(c).cast(pl.Int8) + CODE_SHIFT).fill_null(MISSING) for c in prep["categorical"])
    if codes.max_horizontal().max() >= N_CODES or codes.min_horizontal().min() < MISSING:
        raise ValueError("Unknown category code")

    customers = df.group_by(sc.IDX, maintain_order=True).len()
    lengths = customers["len"].to_numpy()
    if lengths.max() > STEPS:
        raise ValueError(f"A customer has more than {STEPS} statements")
    row = np.repeat(np.arange(len(lengths)), lengths)
    step = STEPS - df.select(pl.int_range(pl.len(), 0, -1).over(sc.IDX)).to_series().to_numpy()
    X = np.zeros((len(lengths), STEPS, values.shape[1]), np.float16)
    C = np.full((len(lengths), STEPS, codes.width), PADDING, np.int8)
    X[row, step], C[row, step] = values, codes.to_numpy()
    return X, C, lengths.astype(np.int8), customers[sc.IDX].to_numpy()


def build(split_names, statements_dir: Path = sc.STATEMENTS_DIR, customers_path: Path = sc.CUSTOMERS_PARQUET,
          splits_dir: Path = sc.SPLITS_DIR, out_dir: Path = SEQUENCES_DIR) -> dict:
    ids = load_splits(splits_dir)
    customers = pl.read_parquet(customers_path, columns=[sc.IDX, sc.ID, sc.TARGET])
    wanted = {n: customers.filter(pl.col(sc.ID).is_in(ids[n])).select(sc.IDX, sc.TARGET).sort(sc.IDX)
              for n in {*split_names, "train"}}
    parts = sorted(statements_dir.glob("*.parquet"))
    out_dir.mkdir(parents=True, exist_ok=True)

    prep_file = out_dir / "preprocess.json"
    if "train" in split_names:
        prep = fit(parts, wanted["train"].select(sc.IDX))
        prep_file.write_text(json.dumps(prep, indent=2))
    else:
        prep = json.loads(prep_file.read_text())  # never refit for another split
    total = sum(wanted[n].height for n in split_names)
    size = total * STEPS * (2 * n_channels(prep) + len(prep["categorical"]))
    print(f"{n_channels(prep)} channels: {len(prep['numeric'])} numeric, {len(prep['flags'])} missing flags, "
          f"{len(prep['time'])} time. Dropped: {len(prep['dropped'])}. Size: {size / GIB:.2f} GiB", flush=True)
    if size > shutil.disk_usage(out_dir).free:
        raise RuntimeError("Not enough free disk space for the sequence arrays")

    with MemoryTracker() as memory:
        for name in split_names:
            keep, folder = wanted[name], out_dir / name
            shutil.rmtree(folder, ignore_errors=True)
            folder.mkdir()
            shape = keep.height, STEPS
            X = np.lib.format.open_memmap(folder / "x.npy", "w+", np.float16, (*shape, n_channels(prep)))
            C = np.lib.format.open_memmap(folder / "c.npy", "w+", np.int8, (*shape, len(prep["categorical"])))
            lengths, order, row = np.zeros(keep.height, np.int8), [], 0
            for path in parts:
                statements = pl.read_parquet(path).join(keep, on=sc.IDX, how="semi")
                if statements.height:
                    x, c, n, idx = transform(statements, prep)
                    X[row:row + len(n)], C[row:row + len(n)], lengths[row:row + len(n)] = x, c, n
                    order.append(idx)
                    row += len(n)
                require_free_memory()
            if not np.array_equal(np.concatenate(order), keep[sc.IDX].to_numpy()):
                raise ValueError(f"{name}: the sequences do not cover exactly the customers in the split")
            X.flush(), C.flush()
            np.save(folder / "length.npy", lengths)
            np.save(folder / "y.npy", keep[sc.TARGET].to_numpy())
            np.save(folder / "idx.npy", keep[sc.IDX].to_numpy())
            peak, free = memory.lap()
            print(f"{name}: {row:,} customers | peak {peak:.2f} GiB | lowest free RAM {free:.2f} GiB", flush=True)
    return prep


@dataclass
class Sequences:
    """One split. x and c stay on disk and are read batch by batch."""
    x: np.ndarray
    c: np.ndarray
    length: np.ndarray
    y: np.ndarray
    idx: np.ndarray


def load(split: str, folder: Path = SEQUENCES_DIR) -> Sequences:
    arrays = {n: np.load(folder / split / f"{n}.npy", mmap_mode="r" if n in "xc" else None)
              for n in ("x", "c", "length", "y", "idx")}
    return Sequences(**arrays)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--splits", nargs="+", choices=NAMES, default=["train", "val"])
    args = parser.parse_args()
    require_free_memory()
    build(args.splits)


if __name__ == "__main__":
    main()
