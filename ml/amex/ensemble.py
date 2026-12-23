"""Blend LightGBM with the GRU and calibrate the result, using validation predictions only.

Run from the repo root:  python -m ml.amex.ensemble

The choices are explained in docs/PHASE4_PLAN.md. The fitted ensemble is saved to models/ensemble/ensemble.npz
(not in git, because it holds the validation scores that new scores are ranked against).
"""
from pathlib import Path

import numpy as np
import polars as pl
from scipy.stats import rankdata
from sklearn.isotonic import IsotonicRegression

from ml.amex import schema as sc
from ml.amex import sequences as sq

LGBM_DIR = sc.ROOT / "models" / "lgbm"
GRU_RUNS = tuple(sc.ROOT / "models" / "gru" / f"final-seed{seed}" for seed in (42, 43))
OUT_FILE = sc.ROOT / "models" / "ensemble" / "ensemble.npz"
GRU_WEIGHT = 0.40
FIELDS = ("lgbm_scores", "lgbm_percentiles", "gru_scores", "gru_percentiles", "lgbm_x", "lgbm_y", "blend_x", "blend_y")


def _reference(scores) -> tuple[np.ndarray, np.ndarray]:
    """The distinct scores in ascending order and the average percentile of each."""
    distinct, first = np.unique(scores, return_index=True)
    return distinct, rankdata(scores)[first] / len(scores)


def _isotonic(score, y) -> tuple[np.ndarray, np.ndarray]:
    model = IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(score, y)
    return model.X_thresholds_, model.y_thresholds_


class Ensemble:
    """Everything it needs is learned in fit(), so one new customer can be scored without any others."""

    def __init__(self, **arrays) -> None:
        self.arrays = {name: np.asarray(arrays[name], dtype=np.float64) for name in FIELDS}

    @classmethod
    def fit(cls, y, lgbm, gru) -> "Ensemble":
        (lgbm_scores, lgbm_percentiles), (gru_scores, gru_percentiles) = _reference(lgbm), _reference(gru)
        arrays = dict.fromkeys(FIELDS, [0.0])
        arrays.update(lgbm_scores=lgbm_scores, lgbm_percentiles=lgbm_percentiles, gru_scores=gru_scores,
                      gru_percentiles=gru_percentiles)
        arrays["lgbm_x"], arrays["lgbm_y"] = _isotonic(lgbm, y)
        arrays["blend_x"], arrays["blend_y"] = _isotonic(cls(**arrays).score(lgbm, gru), y)
        return cls(**arrays)

    def _interpolate(self, x, name: str, start: str, end: str) -> np.ndarray:
        return np.interp(x, self.arrays[f"{name}_{start}"], self.arrays[f"{name}_{end}"])

    def score(self, lgbm, gru) -> np.ndarray:
        """Weighted average of the two percentiles. Good for ranking, but not a probability."""
        return ((1 - GRU_WEIGHT) * self._interpolate(lgbm, "lgbm", "scores", "percentiles")
                + GRU_WEIGHT * self._interpolate(gru, "gru", "scores", "percentiles"))

    def probability(self, lgbm, gru) -> np.ndarray:
        """Calibrated probability of default, relative to the subsampled dataset."""
        return self._interpolate(self.score(lgbm, gru), "blend", "x", "y")

    def lgbm_probability(self, lgbm) -> np.ndarray:
        """Calibrated probability from LightGBM alone, relative to the subsampled dataset."""
        return self._interpolate(lgbm, "lgbm", "x", "y")

    def save(self, path: Path = OUT_FILE) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(path, **self.arrays)

    @classmethod
    def load(cls, path: Path = OUT_FILE) -> "Ensemble":
        with np.load(path) as arrays:
            return cls(**arrays)


def main() -> None:
    val = sq.load("val")
    table = pl.read_parquet(LGBM_DIR / "val_predictions.parquet")
    if not np.array_equal(table[sc.IDX].to_numpy(), val.idx) or not np.array_equal(table[sc.TARGET].to_numpy(), val.y):
        raise ValueError("LightGBM and GRU predictions are not for the same customers in the same order")
    gru = np.mean([np.load(run / "val_predictions.npy") for run in GRU_RUNS], axis=0)
    Ensemble.fit(val.y, table["lgbm"].to_numpy(), gru).save()
    print(f"Fitted on {len(val.y):,} validation customers with GRU weight {GRU_WEIGHT}. Wrote {OUT_FILE}")


if __name__ == "__main__":
    main()
