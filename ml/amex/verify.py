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
import math
import random
import sys
from pathlib import Path

import numpy as np
import polars as pl

from ml.amex import schema as sc
from ml.amex.memory import MemoryTracker, require_free_memory

SUM_TOLERANCE = 1e-5  # relative to the sum of absolute values; parquet stores float32


def _stats(columns: list[str]) -> list[pl.Expr]:
    out = []
    for c in columns:
        x = pl.col(c).cast(pl.Float64)
        out += [x.null_count().alias(f"{c}|nulls"), x.sum().alias(f"{c}|sum"), x.abs().sum().alias(f"{c}|abs"),
                x.min().alias(f"{c}|min"), x.max().alias(f"{c}|max")]
    return out


def compare_totals(train_csv: Path, out_dir: Path) -> list[str]:
    customers = pl.read_parquet(out_dir / "customers.parquet")
    parquet = pl.scan_parquet(out_dir / "statements" / "*.parquet")
    header = pl.read_csv(train_csv, n_rows=0).columns
    numeric = [c for c in header if c not in (sc.ID, sc.DATE, *sc.TEXT_CATEGORIES)]
    overrides = {c: pl.Float64 for c in numeric} | {c: pl.String for c in (sc.ID, sc.DATE, *sc.TEXT_CATEGORIES)}

    raw = pl.scan_csv(train_csv, schema_overrides=overrides)
    text_nulls = [pl.col(c).null_count().alias(f"{c}|nulls") for c in sc.TEXT_CATEGORIES]
    a = raw.select(pl.len().alias("rows"), pl.col(sc.ID).n_unique().alias("customers"), *text_nulls,
                   *_stats(numeric)).collect(engine="streaming").row(0, named=True)
    b = parquet.select(pl.len().alias("rows"), pl.col(sc.IDX).n_unique().alias("customers"), *text_nulls,
                       *_stats(numeric)).collect(engine="streaming").row(0, named=True)

    problems = []
    if customers["n_statements"].sum() != a["rows"] or customers.height != a["customers"]:
        problems.append("customers.parquet does not match the CSV")
    for key in a:
        name, _, stat = key.partition("|")
        if stat == "abs":
            continue
        if stat == "sum":
            ok = abs(a[key] - b[key]) <= SUM_TOLERANCE * max(a[f"{name}|abs"], 1.0)
        elif stat in ("min", "max"):
            ok = (a[key] is None and b[key] is None) or np.float32(a[key]) == np.float32(b[key])
        else:
            ok = a[key] == b[key]
        if not ok:
            problems.append(f"{key}: CSV {a[key]} vs parquet {b[key]}")
    print(f"CSV:     {a['rows']:,} rows, {a['customers']:,} customers")
    print(f"Parquet: {b['rows']:,} rows, {b['customers']:,} customers")
    print(f"Columns compared: {len(numeric)} numeric (missing, sum, min, max), {len(sc.TEXT_CATEGORIES)} text (missing)")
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
            same = got[column] == want or (
                isinstance(want, float) and got[column] is not None
                and math.isclose(got[column], want, rel_tol=2e-7, abs_tol=1e-12)
            )
            if not same:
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
