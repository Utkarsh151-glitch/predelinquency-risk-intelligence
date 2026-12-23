import numpy as np
import pytest

from ml.amex import metrics as m


def test_amex_metric_matches_a_hand_calculation():
    # Ranked riskiest first: default, non-default, default, non-default. Weights 1, 20, 1, 20, total 42.
    y, score = [1, 0, 1, 0], [0.9, 0.8, 0.7, 0.6]
    # Share of defaults minus share of weight, times weight:
    #   (1/2 - 1/42)*1 + (1/2 - 21/42)*20 + (1 - 22/42)*1 + (1 - 1)*20 = 20/42 + 0 + 20/42 + 0 = 40/42
    # Perfect order (weights 1, 1, 20, 20):
    #   (1/2 - 1/42)*1 + (1 - 2/42)*1 + (1 - 22/42)*20 + 0 = 20/42 + 40/42 + 400/42 = 460/42
    assert m.normalized_gini(y, score) == pytest.approx(40 / 460)
    # 4% of 42 is 1.68, cut to 1: only the first default fits, so 1 of 2 defaults is captured.
    assert m.top4_capture(y, score) == pytest.approx(0.5)
    assert m.amex_metric(y, score) == pytest.approx(0.5 * (40 / 460 + 0.5))


def test_top4_capture_counts_non_defaults_twenty_times():
    # 10 defaults and 5 non-defaults weigh 110, so the cut-off is 4. The non-default in third place weighs 20 and
    # ends the top group after 2 defaults. Without weights, 4% of 15 customers would capture nobody.
    y = [1, 1, 0, *[1] * 8, *[0] * 4]
    assert m.top4_capture(y, np.arange(15, 0, -1)) == pytest.approx(0.2)


def test_perfect_and_reversed_rankings():
    y = np.array([1] * 50 + [0] * 950)
    assert m.normalized_gini(y, y) == pytest.approx(1.0)
    assert m.top4_capture(y, y) == 1.0
    assert m.normalized_gini(y, 1 - y) < -0.9
    assert m.top4_capture(y, 1 - y) == 0.0


def test_metric_depends_only_on_the_ranking():
    rng = np.random.default_rng(0)
    y, score = rng.integers(0, 2, 500), rng.random(500)
    assert m.amex_metric(y, score) == pytest.approx(m.amex_metric(y, np.exp(3 * score)))


def test_top_customers():
    y = [1, 0, 1, 0, 0, 0, 0, 0, 0, 1]
    result = m.top_customers(y, np.arange(10, 0, -1), 0.4)
    assert result == {"customers": 4, "recall": pytest.approx(2 / 3), "precision": pytest.approx(0.5)}


def test_calibration_table():
    table = m.calibration_table([0, 0, 1, 1], [0.1, 0.3, 0.6, 0.8], bins=2)
    assert [r["predicted"] for r in table] == pytest.approx([0.2, 0.7])
    assert [r["observed"] for r in table] == [0.0, 1.0]


def test_non_finite_scores_are_rejected():
    with pytest.raises(ValueError):
        m.amex_metric([0, 1], [0.5, float("nan")])


def test_boolean_labels_are_accepted():
    y, score = np.array([True, False, True, False]), [0.9, 0.8, 0.7, 0.6]
    assert m.amex_metric(y, score) == m.amex_metric(y.astype(int), score)
