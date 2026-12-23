"""The scoring package: the percentile table that stands in for the validation scores."""
import numpy as np

from ml.amex.ensemble import Ensemble
from ml.amex.serving_export import difference, history_features, percentile_ensemble, summarize
from ml.amex.synthetic import main_features


def test_summary_keeps_both_ends_and_the_order():
    scores = np.sort(np.random.default_rng(0).random(5_000))
    points, percentiles = summarize(scores, np.linspace(0, 1, 5_000), 101)
    assert len(points) == 101 and points[0] == scores[0] and points[-1] == scores[-1]
    assert (np.diff(points) > 0).all() and (np.diff(percentiles) > 0).all()


def test_summary_ensemble_has_few_points_and_stays_close():
    rng = np.random.default_rng(1)
    y = rng.random(20_000) < 0.25
    lgbm = 1 / (1 + np.exp(-(2 * y + rng.standard_normal(20_000))))
    gru = 1 / (1 + np.exp(-(2 * y + rng.standard_normal(20_000))))
    full = Ensemble.fit(y.astype(int), lgbm, gru)
    summary = percentile_ensemble(full)
    assert len(summary.arrays["lgbm_scores"]) == len(summary.arrays["gru_scores"]) == 1001
    assert np.abs(full.score(lgbm, gru) - summary.score(lgbm, gru)).max() < 0.001
    assert difference(full, summary, lgbm, gru)["customers"] == 20_000


def test_every_slider_has_a_history_chart():
    assert set(main_features()) <= set(history_features())
