import numpy as np
import pytest

from ml.amex import compare as cp
from ml.amex.metrics import amex_metric


@pytest.fixture
def scores():
    """Two equally good models whose errors are independent."""
    rng = np.random.default_rng(2)
    y = (rng.random(6000) < 0.26).astype(int)
    return y, y + rng.normal(size=6000), y + rng.normal(size=6000)


def test_paired_bootstrap_finds_a_real_difference(scores):
    y, a, b = scores
    better = cp.paired_bootstrap(y, a, a + b, repeats=100)
    assert 0 < better["low_95"] < better["mean"] < better["high_95"]
    assert better["observed"] == pytest.approx(amex_metric(y, a + b) - amex_metric(y, a))
    same = cp.paired_bootstrap(y, a, np.exp(a), repeats=20)
    assert same["low_95"] == same["high_95"] == 0


def test_blend_ends_equal_the_single_models(scores):
    y, a, b = scores
    preview = cp.blend_preview(y, a, b)
    assert preview["by_gru_weight"]["0.00"] == pytest.approx(amex_metric(y, a))
    assert preview["by_gru_weight"]["1.00"] == pytest.approx(amex_metric(y, b))
    assert 0.2 < preview["gru_weight"] < 0.8
    assert preview["amex_metric"] == max(preview["by_gru_weight"].values()) and preview["optimistic"]
    assert all(half["gain_over_lgbm"] > 0 for half in preview["chosen_on_one_half"])


def test_rank_blend_ignores_the_scale_of_the_scores():
    a, b = np.array([0.1, 0.5, 0.9]), np.array([0.2, 0.9, 0.3])
    assert cp.rank_blend(a, b, 0.5) == pytest.approx(cp.rank_blend(np.exp(9 * a), b, 0.5))
