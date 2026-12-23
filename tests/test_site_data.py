import json

import numpy as np
import polars as pl
import pytest

from ml.amex import evaluate as ev
from ml.amex import site_data as sd
from ml.amex.convert import convert
from ml.amex.ensemble import Ensemble

SHAP = {"split": "test", "customers": 10, "unit": "log-odds",
        "groups": [{"name": "Payment", "mean_abs_shap": 0.9}, {"name": "Statement history", "mean_abs_shap": 0.1}],
        "statement_features": [{"name": f"P_{i}", "mean_abs_shap": 1 / i} for i in range(2, 9)]
        + [{"name": "n_statements", "mean_abs_shap": 0.1}]}


@pytest.fixture(scope="module")
def inputs():
    rng = np.random.default_rng(3)
    y = (rng.random(2000) < 0.26).astype(np.int8)
    lgbm, gru = (1 / (1 + np.exp(-(4 * y - 2 + 2 * rng.normal(size=2000)))) for _ in range(2))
    ensemble = Ensemble.fit(y, lgbm, gru)
    report = ev.build_report("test", y, lgbm, gru, ensemble, repeats=10)
    report.update(evaluated_on="2026-01-01", code_commit="abc")
    return json.loads(ev.to_json(report)), pl.DataFrame({"target": y, "lgbm": lgbm, "gru": gru}), ensemble


def test_counts_add_up_and_match_the_report(inputs):
    report, predictions, ensemble = inputs
    site = sd.build(report, predictions, ensemble, SHAP, {})
    defaults = int(predictions["target"].sum())
    for name in sd.MODELS:
        raw, weighted = (site["thresholds"][name][k] for k in ("raw", "weighted"))
        for i in range(99):
            assert raw["tp"][i] + raw["fn"][i] == defaults
            assert sum(raw[k][i] for k in ("tp", "fp", "fn", "tn")) == 2000
            assert (weighted["fp"][i], weighted["tn"][i]) == (20 * raw["fp"][i], 20 * raw["tn"][i])
        assert raw["precision"] == report["thresholds"][name]["precision"]
        assert raw["recall"] == report["thresholds"][name]["recall"]
        assert site["models"][name]["roc_auc"]["value"] == report["models"][name]["metrics"]["roc_auc"]


def test_top_customer_points_fit_between_the_curve_points(inputs):
    """The published grid is coarse near zero, so the point lies between two grid values, not on a straight line."""
    report, predictions, ensemble = inputs
    curve = sd.build(report, predictions, ensemble, SHAP, {})["curves"]
    for name in sd.MODELS:
        for point in curve[name]["top"]:
            rate, tpr = point["false_positive_rate"], [0.0, *curve[name]["tpr"]]  # the curve rises from (0, 0)
            after = np.searchsorted(curve["false_positive_rate"], rate)
            assert tpr[after] - 1e-5 <= point["recall"] <= tpr[after + 1] + 1e-5


def test_predictions_must_reproduce_the_published_table(inputs):
    report, predictions, ensemble = inputs
    changed = predictions.with_columns(lgbm=1 - pl.col("lgbm"))
    with pytest.raises(ValueError, match="don't reproduce"):
        sd.build(report, changed, ensemble, SHAP, {})


def test_only_test_results_are_published(inputs):
    report, predictions, ensemble = inputs
    with pytest.raises(ValueError, match="test results only"):
        sd.build({**report, "split": "val"}, predictions, ensemble, SHAP, {})
    with pytest.raises(ValueError, match="test-set explanations"):
        sd.drivers({**SHAP, "split": "val"})


def test_calibration_bins_on_a_hand_checked_example():
    y, probability = np.array([0, 1, 1, 1]), np.array([0.05, 0.05, 0.95, 1.0])
    bins = sd.calibration_bins(y, probability)
    assert [b["customers"] for b in bins] == [2, 0, 0, 0, 0, 0, 0, 0, 0, 2]
    assert (bins[0]["predicted"], bins[0]["observed"]) == (0.05, 0.5)
    assert bins[1]["observed"] is None
    assert bins[9]["interval"] == pytest.approx([0.342380, 1.0], abs=1e-5)  # Wilson interval of 2 out of 2


def test_groups_list_their_top_features():
    groups = sd.drivers(SHAP)["groups"]
    assert [f["name"] for f in groups[0]["top"]] == ["P_2", "P_3", "P_4", "P_5", "P_6"]
    assert groups[1]["top"] == []


def test_dataset_figures(raw_files):
    data_csv, labels_csv, out, rows = raw_files
    customers = convert(data_csv, labels_csv, out)
    data = sd.dataset(customers, pl.scan_parquet(out / "statements" / "*.parquet"), {"train": 1, "val": 1, "test": 1})
    assert (data["customers"], data["statements"]) == (60, len(rows))
    assert sum(b["customers"] for b in data["statements_per_customer"]) == 60
    assert data["weighted_default_rate"] == data["defaults"] / (data["defaults"] + 20 * data["non_defaults"])
