import re

import numpy as np
import pytest
from sklearn.metrics import brier_score_loss

from ml.amex import ensemble as en
from ml.amex import schema as sc
from ml.amex.compare import rank_blend


@pytest.fixture
def val():
    rng = np.random.default_rng(3)
    y = (rng.random(4000) < 0.26).astype(int)
    lgbm, gru = (1 / (1 + np.exp(-(4 * y - 2 + 2 * rng.normal(size=4000)))) for _ in range(2))
    return y, lgbm, gru


def test_score_on_validation_is_the_plain_rank_blend(val):
    y, lgbm, gru = val
    assert en.Ensemble.fit(y, lgbm, gru).score(lgbm, gru) == pytest.approx(rank_blend(lgbm, gru, en.GRU_WEIGHT))


def test_a_customer_scores_the_same_alone_and_in_a_group(val):
    y, lgbm, gru = val
    model = en.Ensemble.fit(y[:3000], lgbm[:3000], gru[:3000])
    together = model.probability(lgbm[3000:], gru[3000:])
    alone = [model.probability(lgbm[i:i + 1], gru[i:i + 1])[0] for i in range(3000, 3050)]
    assert together[:50] == pytest.approx(alone)


def test_calibration_keeps_the_order_and_fixes_bad_probabilities(val):
    y, lgbm, gru = val
    distorted = lgbm ** 4  # same ranking, far too low as probabilities
    model = en.Ensemble.fit(y[:3000], distorted[:3000], gru[:3000])
    calibrated = model.lgbm_probability(distorted[3000:])
    assert (np.diff(calibrated[np.argsort(distorted[3000:])]) >= 0).all()
    assert brier_score_loss(y[3000:], calibrated) < brier_score_loss(y[3000:], distorted[3000:])
    blend = model.probability(distorted, gru)
    assert 0 <= blend.min() and blend.max() <= 1


def test_save_and_load_give_the_same_scores(val, tmp_path):
    y, lgbm, gru = val
    model = en.Ensemble.fit(y, lgbm, gru)
    model.save(tmp_path / "e" / "ensemble.npz")
    loaded = en.Ensemble.load(tmp_path / "e" / "ensemble.npz")
    assert np.array_equal(loaded.probability(lgbm, gru), model.probability(lgbm, gru))


def test_weight_matches_the_written_plan():
    plan = (sc.ROOT / "docs" / "PHASE4_PLAN.md").read_text(encoding="utf-8")
    assert float(re.search(r"GRU weight (0\.\d+), LightGBM", plan)[1]) == en.GRU_WEIGHT
