"""Convert train_data.csv to partitioned parquet without loading it into RAM.

Run from the repo root:  python -m ml.amex.convert

The CSV is streamed in small blocks. Each output part holds complete customers only, ordered by customer and
statement date. Numeric features become float32, categoricals become int8, and missing values stay null.
customer_ID (64 characters) is replaced by an integer customer_idx; customers.parquet maps it back and holds the
target and the number of statements.
"""
import argparse
import csv
import shutil
import time
from pathlib import Path
from typing import Iterator

import polars as pl
import pyarrow as pa
import pyarrow.csv as pacsv

from ml.amex import schema as sc
from ml.amex.memory import MemoryTracker, require_free_memory

ROWS_PER_PART = 200_000
BLOCK_BYTES = 16 * 2**20


def read_blocks(path: Path, block_bytes: int = BLOCK_BYTES) -> Iterator[pl.DataFrame]:
    with open(path, newline="") as f:
        columns = next(csv.reader(f))
    types = {c: pa.float32() for c in columns}
    types.update({c: pa.string() for c in (sc.ID, *sc.TEXT_CATEGORIES)})
    types[sc.DATE] = pa.date32()
    reader = pacsv.open_csv(
        path,
        read_options=pacsv.ReadOptions(block_size=block_bytes),
        convert_options=pacsv.ConvertOptions(column_types=types, null_values=[""], strings_can_be_null=True),
    )
    for batch in reader:
        yield pl.from_arrow(batch)


def encode_categoricals(df: pl.DataFrame) -> pl.DataFrame:
    """Store categoricals as int8. Fails on an unknown text category or a non-integer code."""
    exprs = [
        pl.col(c).replace_strict(list(values), list(range(len(values))), return_dtype=pl.Int8)
        for c, values in sc.TEXT_CATEGORIES.items()
    ]
    for c in sc.CATEGORICAL:
        if c in sc.TEXT_CATEGORIES:
            continue
        if not (df[c].drop_nulls() == df[c].drop_nulls().round()).all():
            raise ValueError(f"{c} has non-integer category codes")
        exprs.append(pl.col(c).cast(pl.Int8))
    return df.with_columns(exprs)


def customer_chunks(blocks: Iterator[pl.DataFrame], rows_per_part: int) -> Iterator[pl.DataFrame]:
    """Regroup blocks into chunks of about rows_per_part rows that never cut a customer in two."""
    buffer: list[pl.DataFrame] = []
    rows = 0
    for block in blocks:
        buffer.append(block)
        rows += block.height
        if rows < rows_per_part:
            continue
        chunk = pl.concat(buffer)
        is_last = chunk[sc.ID] == chunk[sc.ID][-1]
        complete, rest = chunk.filter(~is_last), chunk.filter(is_last)
        if complete.height:
            yield complete
        buffer, rows = [rest], rest.height
    if rows:
        yield pl.concat(buffer)


def convert(train_csv: Path, labels_csv: Path, out_dir: Path, rows_per_part: int = ROWS_PER_PART,
            block_bytes: int = BLOCK_BYTES) -> pl.DataFrame:
    """Write out_dir/statements/part-*.parquet and out_dir/customers.parquet. Returns the customer table."""
    # Build in a temporary folder, so a stopped run never leaves a partial dataset behind.
    tmp = out_dir.with_name(out_dir.name + ".tmp")
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "statements").mkdir(parents=True)

    customers: list[pl.DataFrame] = []
    log: list[dict] = []
    n_customers = n_rows = 0
    with MemoryTracker() as memory:
        started = time.perf_counter()
        for part, chunk in enumerate(customer_chunks(read_blocks(train_csv, block_bytes), rows_per_part)):
            ids = (
                chunk.group_by(sc.ID, maintain_order=True)
                .agg(pl.len().cast(pl.Int16).alias("n_statements"))
                .with_row_index(sc.IDX, offset=n_customers)
                .with_columns(pl.col(sc.IDX).cast(pl.Int32))
            )
            features = [c for c in chunk.columns if c not in (sc.ID, sc.DATE)]
            table = (
                encode_categoricals(chunk)
                .join(ids.select(sc.ID, sc.IDX), on=sc.ID, how="left")
                .select(sc.IDX, sc.DATE, *features)
                .sort(sc.IDX, sc.DATE, maintain_order=True)
            )
            table.write_parquet(tmp / "statements" / f"part-{part:04d}.parquet", compression="zstd",
                                row_group_size=50_000)
            customers.append(ids)
            n_customers += ids.height
            n_rows += table.height
            del chunk, table
            peak, free = memory.lap()
            log.append({"part": part, "rows": n_rows, "customers": n_customers, "peak_process_gib": round(peak, 3),
                        "min_free_ram_gib": round(free, 3), "elapsed_s": round(time.perf_counter() - started, 1)})
            print(f"part {part:3d} | {n_rows:>9,} rows | {n_customers:>7,} customers | peak {peak:.2f} GiB | "
                  f"lowest free RAM {free:.2f} GiB | {log[-1]['elapsed_s']:.0f} s", flush=True)
            require_free_memory()

    table = pl.concat(customers)
    if table[sc.ID].n_unique() != table.height:
        raise ValueError("A customer's rows are not contiguous in the CSV")
    labels = pl.read_csv(labels_csv, schema_overrides={sc.TARGET: pl.Int8})
    joined = table.join(labels, on=sc.ID, how="left", maintain_order="left")
    if labels.height != table.height or joined[sc.TARGET].null_count():
        raise ValueError("Customers in the data and in the labels do not match")
    joined.write_parquet(tmp / "customers.parquet", compression="zstd")
    pl.DataFrame(log).write_csv(tmp / "convert_log.csv")

    # Replace only this step's outputs; other files in the folder are left alone.
    out_dir.mkdir(parents=True, exist_ok=True)
    shutil.rmtree(out_dir / "statements", ignore_errors=True)
    for name in ("statements", "customers.parquet", "convert_log.csv"):
        (tmp / name).replace(out_dir / name)
    tmp.rmdir()
    return joined


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--rows-per-part", type=int, default=ROWS_PER_PART)
    args = parser.parse_args()
    require_free_memory()
    customers = convert(sc.TRAIN_CSV, sc.LABELS_CSV, sc.PROCESSED_DIR, args.rows_per_part)
    size = sum(p.stat().st_size for p in sc.STATEMENTS_DIR.glob("*.parquet")) / 2**30
    print(f"Done: {customers['n_statements'].sum():,} statements, {customers.height:,} customers, {size:.2f} GiB")


if __name__ == "__main__":
    main()
