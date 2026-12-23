"""Check the converted parquet against the original CSV.

Run from the repo root:  python -m ml.amex.verify

1. Re-reads the whole CSV with a different parser (polars; the conversion uses pyarrow) and compares the row count,
   the number of customers, and the missing count, sum, min and max of every numeric column.
2. Picks random byte offsets in the CSV, parses the rows found there with Python's csv module, and compares every
   value with the parquet.
"""
import argparse
import csv
import datetime as dt
import random
import sys
from pathlib import Path
from typing import Iterator

import numpy as np
import polars as pl

from ml.amex import schema as sc
from ml.amex.memory import MemoryTracker, require_free_memory

CHUNK_BYTES = 128 * 2**20
SUM_TOLERANCE = 1e-5  # relative to the sum of absolute values; parquet stores float32


def same_float32(a: float | None, b: float | None) -> bool:
    """Equal up to one float32 step: parsers may round a value halfway between two float32 numbers differently."""
    if a is None or b is None:
        return a is b
    if np.isnan(a) or np.isnan(b):
        return bool(np.isnan(a) and np.isnan(b))
    return abs(np.float32(a) - np.float32(b)) <= np.spacing(abs(np.float32(a)))


def _chunk_stats(df: pl.DataFrame, numeric: list[str]) -> dict[str, np.ndarray]:
    """Per column: missing, sum, sum of absolute values, min, max. Chunks are combined by merge_stats."""
    x = df.select(pl.col(numeric).cast(pl.Float64))
    parts = (x.null_count(), x.sum(), x.select(pl.all().abs().sum()), x.min(), x.max())
    nulls, total, absolute, low, high = (
        np.array([np.nan if v is None else v for v in part.row(0)], dtype=np.float64) for part in parts
    )
    return {"nulls": nulls, "sum": total, "abs": absolute, "min": low, "max": high}


def merge_stats(a: dict | None, b: dict) -> dict:
    if a is None:
        return b
    combine = {"nulls": np.add, "sum": np.add, "abs": np.add, "min": np.fmin, "max": np.fmax}
    return {name: f(a[name], b[name]) for name, f in combine.items()}


def csv_chunks(path: Path, columns: list[str], chunk_bytes: int = CHUNK_BYTES) -> Iterator[pl.DataFrame]:
    """Parse the CSV with polars, a fixed number of bytes at a time, cutting only at line ends."""
    schema = {c: pl.String if c in (sc.ID, sc.DATE, *sc.TEXT_CATEGORIES) else pl.Float64 for c in columns}
    with open(path, "rb") as f:
        f.readline()
        while data := f.read(chunk_bytes):
            yield pl.read_csv(data + f.readline(), has_header=False, schema=schema)


def compare_totals(train_csv: Path, out_dir: Path, chunk_bytes: int = CHUNK_BYTES) -> list[str]:
    header = pl.read_csv(train_csv, n_rows=0).columns
    text = list(sc.TEXT_CATEGORIES)
    numeric = [c for c in header if c not in (sc.ID, sc.DATE, *text)]
    customers = pl.read_parquet(out_dir / "customers.parquet")

    a = b = None
    ids: set[str] = set()
    indexes: set[int] = set()
    rows = {"CSV": 0, "Parquet": 0}
    text_missing = {"CSV": np.zeros(len(text), int), "Parquet": np.zeros(len(text), int)}
    for df in csv_chunks(train_csv, header, chunk_bytes):
        require_free_memory()
        a = merge_stats(a, _chunk_stats(df, numeric))
        ids.update(df[sc.ID].unique())
        rows["CSV"] += df.height
        text_missing["CSV"] += df.select(text).null_count().row(0)
    for part in sorted((out_dir / "statements").glob("*.parquet")):
        df = pl.read_parquet(part)
        b = merge_stats(b, _chunk_stats(df, numeric))
        indexes.update(df[sc.IDX].unique())
        rows["Parquet"] += df.height
        text_missing["Parquet"] += df.select(text).null_count().row(0)

    problems = []
    if rows["CSV"] != rows["Parquet"] or customers["n_statements"].sum() != rows["CSV"]:
        problems.append(f"row counts differ: {rows}, customers.parquet {customers['n_statements'].sum()}")
    if ids != set(customers[sc.ID]) or indexes != set(customers[sc.IDX]):
        problems.append("the sets of customers differ")
    for i, c in enumerate(text):
        if text_missing["CSV"][i] != text_missing["Parquet"][i]:
            problems.append(f"{c}|nulls: CSV {text_missing['CSV'][i]} vs parquet {text_missing['Parquet'][i]}")
    for i, c in enumerate(numeric):
        close = {
            "nulls": a["nulls"][i] == b["nulls"][i],
            "sum": abs(a["sum"][i] - b["sum"][i]) <= SUM_TOLERANCE * max(a["abs"][i], 1.0),
            "min": same_float32(a["min"][i], b["min"][i]),
            "max": same_float32(a["max"][i], b["max"][i]),
        }
        problems += [f"{c}|{k}: CSV {a[k][i]} vs parquet {b[k][i]}" for k, ok in close.items() if not ok]
    print(f"CSV:     {rows['CSV']:,} rows, {len(ids):,} customers")
    print(f"Parquet: {rows['Parquet']:,} rows, {len(indexes):,} customers")
    print(f"Columns compared: {len(numeric)} numeric (missing, sum, min, max), {len(text)} text (missing)")
    return problems


def _expected(column: str, text: str):
    if text == "":
        return None
    if column == sc.DATE:
        return dt.date.fromisoformat(text)
    if column in sc.TEXT_CATEGORIES:
        return sc.TEXT_CATEGORIES[column].index(text)
    return float(np.float32(float(text)))


def sample_rows(train_csv: Path, count: int, seed: int) -> list[dict[str, str]]:
    rng = random.Random(seed)
    rows = []
    with open(train_csv, "rb") as f:
        header = next(csv.reader([f.readline().decode()]))
        start, end = f.tell(), train_csv.stat().st_size
        while len(rows) < count:
            f.seek(rng.randrange(start, end))
            f.readline()  # skip the partial line
            line = f.readline().decode()
            if line.strip():
                rows.append(dict(zip(header, next(csv.reader([line])), strict=True)))
    return rows


def compare_rows(train_csv: Path, out_dir: Path, count: int = 200, seed: int = 0) -> list[str]:
    rows = sample_rows(train_csv, count, seed)
    wanted = pl.DataFrame({sc.ID: [r[sc.ID] for r in rows]}).unique()
    ids = pl.read_parquet(out_dir / "customers.parquet").join(wanted, on=sc.ID, how="semi")
    index = dict(ids.select(sc.ID, sc.IDX).iter_rows())
    found = (
        pl.scan_parquet(out_dir / "statements" / "*.parquet")
        .filter(pl.col(sc.IDX).is_in(list(index.values())))
        .collect(engine="streaming")
    )
    problems = []
    for r in rows:
        match = found.filter((pl.col(sc.IDX) == index[r[sc.ID]]) & (pl.col(sc.DATE) == _expected(sc.DATE, r[sc.DATE])))
        if match.height != 1:
            problems.append(f"{match.height} parquet rows for {r[sc.ID][:12]} {r[sc.DATE]}")
            continue
        got = match.row(0, named=True)
        for column, text in r.items():
            if column == sc.ID:
                continue
            want = _expected(column, text)
            if not (same_float32(want, got[column]) if isinstance(want, float) else got[column] == want):
                problems.append(f"{r[sc.ID][:12]} {r[sc.DATE]} {column}: CSV {want} vs parquet {got[column]}")
    print(f"Spot check: {len(rows)} random rows, {len(rows) * (len(rows[0]) - 1):,} values compared")
    return problems


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--rows", type=int, default=200, help="Number of random rows to compare")
    args = parser.parse_args()
    require_free_memory()
    with MemoryTracker() as memory:
        problems = compare_rows(sc.TRAIN_CSV, sc.PROCESSED_DIR, args.rows)
        problems += compare_totals(sc.TRAIN_CSV, sc.PROCESSED_DIR)
        peak, free = memory.lap()
    print(f"Peak memory {peak:.2f} GiB, lowest free RAM {free:.2f} GiB")
    if problems:
        print(f"FAILED: {len(problems)} differences", *problems[:20], sep="\n  ")
        sys.exit(1)
    print("PASSED: the parquet matches the CSV")


if __name__ == "__main__":
    main()
