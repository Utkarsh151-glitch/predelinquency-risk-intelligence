import datetime as dt

import numpy as np
import polars as pl
import pytest

from ml.amex import schema as sc
from ml.amex import sequences as sq
from ml.amex.convert import convert
from ml.amex.splits import make_splits, save_splits

PREP = {"numeric": ["P_2"], "flags": ["P_2"], "time": [sq.GAP, sq.POSITION], "categorical": list(sc.CATEGORICAL),
        "scale": {"P_2": [1.0, 2.0], sq.GAP: [30.0, 10.0], sq.POSITION: [0.0, 1.0]}, "clip_sd": 5.0}


def statements(**columns):
    """Customer 4 has three statements (listed out of order), customer 9 has one."""
    base = {sc.IDX: [4, 4, 4, 9], sc.DATE: [dt.date(2017, 3, 1), dt.date(2017, 1, 1), dt.date(2017, 1, 31),
                                          dt.date(2017, 5, 1)], "P_2": [3.0, 1.0, None, 100.0]}
    base.update({c: [0] * 4 for c in sc.CATEGORICAL}, **columns)
    schema = {sc.IDX: pl.Int32, sc.DATE: pl.Date, "P_2": pl.Float32, **{c: pl.Int8 for c in sc.CATEGORICAL}}
    return pl.DataFrame(base, schema=schema)


def test_sequences_match_a_hand_calculation():
    X, C, lengths, idx = sq.transform(statements(), PREP)
    assert X.dtype == np.float16 and X.shape == (2, 13, 4)
    assert idx.tolist() == [4, 9] and lengths.tolist() == [3, 1]
    # Columns: scaled P_2, P_2 missing flag, scaled gap, position from the end. Oldest statement first.
    assert X[0, 10:].tolist() == [[0, 0, 0, 3], [0, 1, 0, 2], [1, 0, pytest.approx(-0.1, abs=1e-3), 1]]
    assert X[1, 12].tolist() == [5, 0, 0, 1]  # (100 - 1) / 2 is clipped to 5
    assert not X[0, :10].any() and not X[1, :12].any()  # left padding
    assert (C[0, :10] == sq.PADDING).all() and (C[0, 10:] != sq.PADDING).all()


def test_padding_missing_and_minus_one_have_separate_indices():
    minus_one_in_d64 = sc.TEXT_CATEGORIES["D_64"].index("-1")
    _, C, _, _ = sq.transform(statements(D_64=[minus_one_in_d64, None, 1, 1], D_126=[-1, None, 0, 1]), PREP)
    for c in ("D_64", "D_126"):
        steps = C[0, :, sc.CATEGORICAL.index(c)]
        padding, missing, _, minus_one = steps[9:]
        assert padding == sq.PADDING and missing == sq.MISSING
        assert minus_one not in (sq.PADDING, sq.MISSING)


def test_unknown_category_is_rejected():
    with pytest.raises(ValueError, match="category"):
        sq.transform(statements(B_38=[8, 1, 1, 1]), PREP)


@pytest.fixture
def pipeline(raw_files):
    data_csv, labels_csv, processed, _ = raw_files
    customers = convert(data_csv, labels_csv, processed, rows_per_part=100)
    splits = make_splits(customers)
    save_splits(splits, processed / "splits")
    paths = [processed / p for p in ("statements", "customers.parquet", "splits", "sequences")]
    return customers, splits, paths


def test_build_covers_each_split_in_order(pipeline):
    customers, splits, paths = pipeline
    prep = sq.build(["train", "val"], *paths)
    assert not (paths[-1] / "test").exists()
    for name in ("train", "val"):
        data = sq.load(name, paths[-1])
        expected = customers.filter(pl.col(sc.ID).is_in(splits[name])).sort(sc.IDX)
        assert data.idx.tolist() == expected[sc.IDX].to_list()
        assert data.y.tolist() == expected[sc.TARGET].to_list()
        assert data.length.tolist() == expected["n_statements"].to_list()
        assert data.x.shape == (expected.height, 13, sq.n_channels(prep))
        assert np.isfinite(data.x).all() and np.abs(data.x[:, :, :len(prep["numeric"])]).max() <= sq.CLIP_SD
    assert "D_39" in prep["flags"] and "P_2" not in prep["flags"]


def test_scaling_uses_train_customers_only(pipeline):
    customers, splits, (statements_dir, *_) = pipeline
    parts = sorted(statements_dir.glob("*.parquet"))
    train = customers.filter(pl.col(sc.ID).is_in(splits["train"])).select(sc.IDX)
    prep = sq.fit(parts, train)
    changed = statements_dir.parent / "changed.parquet"
    (pl.read_parquet(parts).with_columns(
        pl.when(pl.col(sc.IDX).is_in(train[sc.IDX].to_list())).then(pl.col("P_2")).otherwise(1e6).cast(pl.Float32)
        .alias("P_2")).write_parquet(changed))
    assert sq.fit([changed], train)["scale"]["P_2"] == pytest.approx(prep["scale"]["P_2"])
