import json

import lightgbm as lgb
import numpy as np
import polars as pl
import pytest

from ml.amex import explain_lgbm as ex
from ml.amex import schema as sc
from ml.amex import train_lgbm as tr

SMALL = {**tr.BASE, "num_leaves": 7, "min_data_in_leaf": 5, "num_threads": 1, "feature_fraction": 0.8}


@pytest.fixture
def features_dir(tmp_path):
    """Synthetic customer features where P_2_last carries the signal."""
    rng = np.random.default_rng(3)
    for split, n in (("train", 1500), ("val", 600)):
        signal = rng.normal(size=n)
        columns = {sc.IDX: np.arange(n, dtype=np.int32), "P_2_last": signal.astype(np.float32),
                   "D_39_mean": rng.normal(size=n).astype(np.float32),
                   **{f"{c}_last": rng.integers(0, 3, n).astype(np.int8) for c in sc.CATEGORICAL},
                   "n_statements": rng.integers(1, 14, n).astype(np.int8),
                   sc.TARGET: (signal + rng.normal(size=n) > 1).astype(np.int8)}
        (tmp_path / split).mkdir()
        pl.DataFrame(columns).write_parquet(tmp_path / split / "part-0000.parquet")
    return tmp_path


def test_tuning_saves_a_model_and_reuses_finished_trials(features_dir, tmp_path):
    out = tmp_path / "out"
    tuner = tr.Tuner(out, features_dir, SMALL, max_rounds=30, patience=10)
    best = tuner.tune([("num_leaves", [3])])
    report = tuner.save(best)
    assert len(tuner.trials) == 3  # base, one change, class weights
    assert report["metrics"]["amex_metric"] == pytest.approx(best["val_amex"], abs=1e-6)
    assert report["metrics"]["roc_auc"] > 0.75
    assert json.loads((out / "val_report.json").read_text())["split"] == "val"

    again = tr.Tuner(out, features_dir, SMALL, max_rounds=30, patience=10)
    assert again.run({}) == tuner.trials[0] and len(again.trials) == 3


def test_bootstrap_gain_sees_a_real_improvement_only():
    rng = np.random.default_rng(0)
    y = rng.integers(0, 2, 4000)
    noise = rng.normal(size=4000)
    low, _ = tr.bootstrap_gain(y, noise, y + 0.5 * noise, repeats=50)
    assert low > 0
    assert tr.bootstrap_gain(y, noise, noise, repeats=50) == (0, 0)


def test_shap_values_add_up_and_name_the_signal():
    rng = np.random.default_rng(1)
    X = rng.normal(size=(1200, 3)).astype(np.float32)
    names = ["P_2_last", "D_39_mean", "n_statements"]
    booster = lgb.train({"objective": "binary", "verbosity": -1, "num_threads": 1},
                        lgb.Dataset(X, (X[:, 0] > 0).astype(int), feature_name=names), 20)
    values, base = ex.shap_values(booster, X)
    assert values.sum(axis=1) + base == pytest.approx(booster.predict(X, raw_score=True), abs=1e-3)
    assert ex.global_importance(values, [ex.group_name(n) for n in names])[0]["name"] == "Payment"


def test_reasons_add_up_groups_and_show_direction():
    names = ["D_39_last", "D_39_mean", "P_2_last_minus_first", "n_statements"]
    values = np.array([[0.5, 0.4, -0.7, 0.0], [0.5, -0.4, 0.2, -0.3]])
    assert ex.reasons(values, names) == [
        ["Delinquency features ↑", "Payment features ↓"],
        ["Statement history features ↓", "Payment features ↑", "Delinquency features ↑"]]
    assert ex.statement_feature("P_2_last_minus_first") == "P_2"
