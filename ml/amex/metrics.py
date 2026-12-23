"""Evaluation metrics, including the AmEx competition metric.

Kaggle kept only 5% of the non-defaulters, so the competition metric gives each of them a weight of 20. Every other
metric here is unweighted and describes the subsampled dataset, not a real portfolio.
"""
import numpy as np
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

NEGATIVE_WEIGHT = 20
CAPTURE_FRACTION = 0.04


def _riskiest_first(y, score) -> np.ndarray:
    y, score = np.asarray(y, dtype=np.float64), np.asarray(score, dtype=np.float64)
    if y.shape != score.shape or not np.isfinite(score).all():
        raise ValueError("Labels and scores must have the same shape and scores must be finite")
    return y[np.argsort(-score, kind="stable")]


def _weighted_gini(y_sorted: np.ndarray) -> float:
    weight = np.where(y_sorted == 1, 1, NEGATIVE_WEIGHT)
    population = np.cumsum(weight) / weight.sum()
    defaults = np.cumsum(y_sorted) / y_sorted.sum()
    return float(((defaults - population) * weight).sum())


def normalized_gini(y, score) -> float:
    """Weighted Gini of the ranking divided by the Gini of a perfect ranking."""
    return _weighted_gini(_riskiest_first(y, score)) / _weighted_gini(_riskiest_first(y, y))


def top4_capture(y, score) -> float:
    """Share of all defaults found within the riskiest 4% of total weight."""
    y_sorted = _riskiest_first(y, score)
    weight = np.where(y_sorted == 1, 1, NEGATIVE_WEIGHT)
    cutoff = int(CAPTURE_FRACTION * weight.sum())
    return float(y_sorted[np.cumsum(weight) <= cutoff].sum() / y_sorted.sum())


def amex_metric(y, score) -> float:
    return 0.5 * (normalized_gini(y, score) + top4_capture(y, score))


def top_customers(y, score, fraction: float) -> dict[str, float]:
    """Recall and precision when flagging the riskiest `fraction` of customers, each counted once."""
    y_sorted = _riskiest_first(y, score)
    n = int(fraction * len(y_sorted))
    found = y_sorted[:n].sum()
    return {"customers": n, "recall": float(found / y_sorted.sum()), "precision": float(found / n)}


def calibration_table(y, probability, bins: int = 10) -> list[dict[str, float]]:
    """Mean predicted probability and observed default rate in equal-sized groups, lowest risk first."""
    y, probability = np.asarray(y), np.asarray(probability)
    groups = np.array_split(np.argsort(probability, kind="stable"), bins)
    return [{"customers": len(g), "predicted": float(probability[g].mean()), "observed": float(y[g].mean())}
            for g in groups]


def evaluate(y, probability) -> dict:
    return {
        "customers": len(y),
        "default_rate": float(np.mean(y)),
        "amex_metric": amex_metric(y, probability),
        "normalized_gini": normalized_gini(y, probability),
        "top4_capture": top4_capture(y, probability),
        "roc_auc": float(roc_auc_score(y, probability)),
        "pr_auc": float(average_precision_score(y, probability)),
        "brier": float(brier_score_loss(y, probability)),
        "top_4pct_customers": top_customers(y, probability, 0.04),
        "top_10pct_customers": top_customers(y, probability, 0.10),
        "calibration": calibration_table(y, probability),
    }
