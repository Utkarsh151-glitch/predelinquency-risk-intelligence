"""Histories built from the copula, and the privacy check on them."""
import numpy as np
import polars as pl
import pytest

torch = pytest.importorskip("torch")

from ml.amex import schema as sc  # noqa: E402
from ml.amex.synthetic import DAY, STEPS, histories, main_features, to_statements  # noqa: E402


def test_sliders_are_the_most_important_features():
    assert main_features() == ["P_2", "D_39", "B_4", "B_3", "D_48", "R_1", "S_3", "B_2"]


def test_statements_cover_consecutive_months_and_read_back_the_same():
    features = [DAY, "P_2", "B_30"]
    x = np.full((2, STEPS, 3), np.nan, np.float32)
    x[..., 0], x[..., 1], x[..., 2] = 31, 0.5, 1
    x[0, 12, 1] = np.nan
    table = to_statements(x, np.array([3, 13]), features)
    assert table.group_by(sc.IDX, maintain_order=True).len()["len"].to_list() == [3, 13]
    dates = table.filter(pl.col(sc.IDX) == 1)[sc.DATE]
    assert [(d.year, d.month) for d in dates] == [(2017, m) for m in range(3, 13)] + [(2018, m) for m in (1, 2, 3)]
    assert str(dates[11]) == "2018-02-28"  # day 31 becomes the last day of a short month
    back, lengths, _ = histories(table, ["P_2"])
    assert lengths.tolist() == [3, 13] and np.isnan(back[0, 12, 0]) and np.isnan(back[0, 0, 0]) and back[1, 0, 0] == 0.5
