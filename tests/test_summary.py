import polars as pl

from ml.amex.convert import convert
from ml.amex.splits import make_splits
from ml.amex.summary import build


def test_summary_figures_and_no_customer_ids(raw_files):
    data_csv, labels_csv, out, rows = raw_files
    customers = convert(data_csv, labels_csv, out)
    text = build(customers, pl.scan_parquet(out / "statements" / "*.parquet"), make_splits(customers))
    assert f"| Statements | {len(rows):,} |" in text
    assert "| Customers | 60 |" in text
    assert "| Features | 16 (5 numeric, 11 categorical) |" in text
    missing = sum(r[3] == "" for r in rows) / len(rows)  # D_39
    assert f"| `D_39` | {missing:.2%} |" in text
    assert not any(customer in text for customer in customers["customer_ID"])
