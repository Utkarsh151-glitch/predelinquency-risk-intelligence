import datetime as dt

import numpy as np
import polars as pl
import pytest

from ml.amex import features as ft
from ml.amex import schema as sc
from ml.amex.convert import convert
from ml.amex.splits import make_splits, save_splits


def statements(**columns):
    """Statements of customer 0 (three months) and customer 1 (one month)."""
    base = {sc.IDX: [0, 0, 0, 1], sc.DATE: [dt.date(2017, m, 1) for m in (1, 2, 3, 1)], "P_2": [1.0, 2.0, 6.0, 4.0]}
    base.update({c: [0, 0, 0, 0] for c in sc.CATEGORICAL})
    base.update(columns)
    schema = {sc.IDX: pl.Int32, sc.DATE: pl.Date, "P_2": pl.Float32, **{c: pl.Int8 for c in sc.CATEGORICAL}}
    return pl.DataFrame(base, schema=schema)


def test_numeric_statistics_match_a_hand_calculation():
    first, single = ft.aggregate(statements()).to_dicts()
    assert [first[f"P_2_{s}"] for s in ft.NUMERIC_STATS] == pytest.approx([6, 3, 7**0.5, 1, 6, 5])
    assert first["n_statements"] == 3
    assert [single[f"P_2_{s}"] for s in ("last", "mean", "min", "max", "last_minus_first")] == [4, 4, 4, 4, 0]
    assert single["P_2_std"] is None  # undefined for one statement


def test_order_of_rows_does_not_matter():
    df = statements()
    assert ft.aggregate(df).equals(ft.aggregate(df.reverse()))


def test_missing_last_value_stays_missing():
    row = ft.aggregate(statements(P_2=[1.0, 2.0, None, 4.0])).to_dicts()[0]
    assert row["P_2_last"] is None and row["P_2_last_minus_first"] is None
    assert row["P_2_mean"] == 1.5


def test_minus_one_category_is_not_missing():
    minus_one_in_d64 = sc.TEXT_CATEGORIES["D_64"].index("-1")
    table = ft.aggregate(statements(D_64=[1, 1, minus_one_in_d64, None], D_117=[2, 2, -1, None],
                                    D_126=[0, 1, -1, None]))
    for c in ("D_64", "D_117", "D_126"):
        real, missing = table[f"{c}_last"].to_list()
        assert real is not None and real >= 0  # LightGBM treats negative codes as missing
        assert missing is None
    assert table["D_126_nunique"].to_list() == [3, 0]


def test_build_and_load(raw_files):
    data_csv, labels_csv, processed, _ = raw_files
    customers = convert(data_csv, labels_csv, processed, rows_per_part=100)
    splits_dir, out = processed / "splits", processed / "features"
    splits = make_splits(customers)
    save_splits(splits, splits_dir)
    ft.build(["train", "val"], processed / "statements", processed / "customers.parquet", splits_dir, out)
    assert not (out / "test").exists()

    for name in ("train", "val"):
        X, y, idx, names, categorical = ft.load_matrix(name, out)
        expected = customers.filter(pl.col(sc.ID).is_in(splits[name])).sort(sc.IDX)
        assert idx.tolist() == expected[sc.IDX].to_list()
        assert y.tolist() == expected[sc.TARGET].to_list()
        n_numeric = len(sc.numeric_features(pl.read_parquet_schema(processed / "statements" / "part-0000.parquet")))
        assert X.shape == (len(splits[name]), 6 * n_numeric + 2 * len(sc.CATEGORICAL) + 1)
        assert set(categorical) <= set(names)
        assert np.array_equal(X[:, names.index("n_statements")], expected["n_statements"].to_numpy())
        assert np.nanmin(X[:, [names.index(c) for c in categorical]]) >= 0


def test_matrix_is_reused_and_replaced_when_features_change(raw_files):
    data_csv, labels_csv, processed, _ = raw_files
    save_splits(make_splits(convert(data_csv, labels_csv, processed, rows_per_part=100)), processed / "splits")
    paths = processed / "statements", processed / "customers.parquet", processed / "splits", processed / "features"
    ft.build(["val"], *paths)
    first = np.array(ft.load_matrix("val", paths[-1])[0])
    assert np.array_equal(ft.load_matrix("val", paths[-1])[0], first, equal_nan=True)
    ft.build(["val"], *paths)
    assert not (paths[-1] / "val.npy").exists()
