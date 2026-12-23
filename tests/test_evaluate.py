import hashlib
import json

import numpy as np
import pytest

from ml.amex import evaluate as ev
from ml.amex.ensemble import Ensemble


@pytest.fixture(scope="module")
def report():
    rng = np.random.default_rng(5)
    y = (rng.random(6000) < 0.26).astype(int)
    lgbm, gru = (1 / (1 + np.exp(-(4 * y - 2 + 2 * rng.normal(size=6000)))) for _ in range(2))
    ensemble = Ensemble.fit(y[:3000], lgbm[:3000], gru[:3000])
    return y[3000:], lgbm[3000:], ev.build_report("synthetic", y[3000:], lgbm[3000:], gru[3000:], ensemble, repeats=40)


def test_all_three_models_are_reported_with_intervals(report):
    _, _, r = report
    assert set(r["models"]) == {"lightgbm", "gru", "ensemble"}
    for model in r["models"].values():
        assert set(model["metrics"]) == set(model["intervals_95"])
        low, high = model["intervals_95"]["amex_metric"]
        assert low < model["metrics"]["amex_metric"] < high
    assert "brier_uncalibrated" not in r["models"]["ensemble"]["metrics"]
    assert "brier_calibrated" not in r["models"]["gru"]["metrics"]


def test_differences_match_the_reported_metrics(report):
    _, _, r = report
    for name, (candidate, baseline) in ev.DIFFERENCES.items():
        gap = r["differences"][name]["roc_auc"]
        a, b = (r["models"][m]["metrics"]["roc_auc"] for m in (candidate, baseline))
        assert gap["observed"] == pytest.approx(a - b)
        assert gap["interval_95"][0] <= gap["mean"] <= gap["interval_95"][1]


def test_bootstrap_pairs_the_models_and_repeats_exactly():
    rng = np.random.default_rng(1)
    y = (rng.random(800) < 0.3).astype(int)
    score = 1 / (1 + np.exp(-y - rng.normal(size=800)))
    models = {"a": {"score": score}, "b": {"score": score ** 2}}  # same ranking, so the same metrics if paired
    samples = ev.bootstrap(y, models, repeats=20)
    assert all(s["a"] == s["b"] for s in samples)
    assert samples == ev.bootstrap(y, models, repeats=20)


def test_threshold_table_counts_customers(report):
    y, _, _ = report
    table = ev.threshold_table(np.array([0, 1, 1, 0]), np.array([0.2, 0.5, 0.9, 0.5]))
    at_half = int(np.flatnonzero(ev.THRESHOLDS == 0.5)[0])
    assert table["flagged"][at_half] == 3 and table["defaults_found"][at_half] == 2
    assert table["precision"][at_half] == pytest.approx(2 / 3, abs=1e-5) and table["recall"][at_half] == 1
    assert table["flagged"][-1] == 0 and table["precision"][-1] is None


def test_report_is_aggregate_and_survives_json(report):
    y, lgbm, r = report
    assert json.loads(ev.to_json(r)) == json.loads(json.dumps(r))
    assert not any(len(v) >= 500 for c in r["curves"].values() for v in (c.values() if isinstance(c, dict) else [c]))


def test_changed_model_is_refused(tmp_path):
    names = ["models/lgbm/model.txt", "models/gru/a.pt", "models/gru/b.pt"]
    rows = []
    for name in names:
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(name)
        rows.append(f"| `{name}` | `{hashlib.sha256(name.encode()).hexdigest()}` |")
    plan = tmp_path / "plan.md"
    plan.write_text("\n".join(rows))
    ev.check_models(plan, tmp_path)
    (tmp_path / names[0]).write_text("retrained")
    with pytest.raises(ValueError, match="not the model fixed"):
        ev.check_models(plan, tmp_path)
