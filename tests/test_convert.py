import numpy as np
import polars as pl
import pytest

from ml.amex import schema as sc
from ml.amex.convert import convert
from ml.amex.memory import LowMemoryError, require_free_memory
from ml.amex.verify import compare_rows, compare_totals, same_float32


@pytest.fixture
def converted(raw_files):
    data_csv, labels_csv, out, rows = raw_files
    # Small blocks and parts, so customers cross block and part borders.
    customers = convert(data_csv, labels_csv, out, rows_per_part=50, block_bytes=4096)
    return data_csv, labels_csv, out, rows, customers


def test_output_matches_csv(converted):
    data_csv, _, out, rows, customers = converted
    assert customers["n_statements"].sum() == len(rows)
    assert compare_totals(data_csv, out) == []
    assert compare_totals(data_csv, out, chunk_bytes=3000) == []  # chunk size must not matter
    assert compare_rows(data_csv, out, count=100) == []


def test_customers_are_never_split_across_parts(converted):
    _, _, out, _, customers = converted
    parts = sorted((out / "statements").glob("*.parquet"))
    assert len(parts) > 3
    seen = [i for p in parts for i in pl.read_parquet(p)[sc.IDX].unique().to_list()]
    assert sorted(seen) == list(range(customers.height))


def test_missing_values_and_minus_one_stay_distinct(converted):
    _, _, out, rows, _ = converted
    df = pl.read_parquet(out / "statements" / "*.parquet")
    raw = [r[6] for r in rows]  # D_64
    assert df["D_64"].dtype == pl.Int8
    assert df["D_64"].null_count() == raw.count("")
    assert (df["D_64"] == sc.TEXT_CATEGORIES["D_64"].index("-1")).sum() == raw.count("-1")


def test_unknown_category_stops_conversion(raw_files):
    data_csv, labels_csv, out, _ = raw_files
    data_csv.write_text(data_csv.read_text().replace(",CO,", ",ZZ,"))
    with pytest.raises(pl.exceptions.InvalidOperationError):
        convert(data_csv, labels_csv, out)
    assert not out.exists()


def test_split_customer_in_csv_is_rejected(raw_files):
    data_csv, labels_csv, out, _ = raw_files
    lines = data_csv.read_text().splitlines()
    first = next(i for i in range(2, len(lines)) if lines[i][:64] == lines[1][:64])
    lines.append(lines.pop(first))  # move one statement of the first customer to the end
    data_csv.write_text("\n".join(lines) + "\n")
    with pytest.raises(ValueError, match="not contiguous"):
        convert(data_csv, labels_csv, out, rows_per_part=50, block_bytes=4096)


def test_verification_notices_a_changed_value(converted):
    data_csv, _, out, _, _ = converted
    part = out / "statements" / "part-0000.parquet"
    df = pl.read_parquet(part)
    df.with_columns(pl.when(pl.int_range(pl.len()) == 0).then(9.0).otherwise(pl.col("P_2")).cast(pl.Float32)
                    .alias("P_2")).write_parquet(part)
    assert any(p.startswith("P_2|") for p in compare_totals(data_csv, out))


def test_low_memory_guard():
    with pytest.raises(LowMemoryError):
        require_free_memory(limit=2**60)


def test_same_float32_allows_one_rounding_step_only():
    x = np.float32(0.3)
    one, two = x + np.spacing(x), x + 2 * np.spacing(x)
    assert same_float32(x, one) and same_float32(None, None)
    assert not same_float32(x, two) and not same_float32(x, None) and not same_float32(None, x)
