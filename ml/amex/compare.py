"""Compare the GRU with LightGBM on the validation split, and preview a blend.

Run from the repo root:  python -m ml.amex.compare models/gru/final-seed42 models/gru/final-seed43

Reads saved validation predictions only. The first GRU folder is the one compared with LightGBM. Results go to
models/gru/val_comparison.json (not in git).
"""
import argparse
import json
from pathlib import Path

import numpy as np
import polars as pl
from scipy.stats import rankdata

from ml.amex import schema as sc
from ml.amex import sequences as sq
from ml.amex.metrics import amex_metric, evaluate

LGBM_PREDICTIONS = sc.ROOT / "models" / "lgbm" / "val_predictions.parquet"
OUT_FILE = sc.ROOT / "models" / "gru" / "val_comparison.json"
SEED = 42
WEIGHTS = np.linspace(0, 1, 21)  # share of the GRU in the blend


def paired_bootstrap(y, baseline, candidate, repeats: int = 1000, seed: int = SEED) -> dict[str, float]:
    """Candidate minus baseline on the AmEx metric, scoring both on the same resampled customers each time."""
    rng = np.random.default_rng(seed)
    gains = np.empty(repeats)
    for i in range(repeats):
        rows = rng.integers(0, len(y), len(y))
        gains[i] = amex_metric(y[rows], candidate[rows]) - amex_metric(y[rows], baseline[rows])
    low, high = np.percentile(gains, [2.5, 97.5])
    return {"observed": amex_metric(y, candidate) - amex_metric(y, baseline), "mean": float(gains.mean()),
            "low_95": float(low), "high_95": float(high), "repeats": repeats}


def rank_blend(lgbm, gru, gru_weight: float) -> np.ndarray:
    """Weighted average of the two models' ranks, scaled to 0-1."""
    return ((1 - gru_weight) * rankdata(lgbm) + gru_weight * rankdata(gru)) / len(lgbm)


def blend_preview(y, lgbm, gru) -> dict:
    """The best weight and its score come from the same customers, so the score is optimistic.

    The cross-checked score picks the weight on one half of the customers and measures it on the other half.
    """
    scores = [amex_metric(y, rank_blend(lgbm, gru, w)) for w in WEIGHTS]
    half = np.random.default_rng(SEED).permutation(len(y)) % 2 == 0
    checked = []
    for choose, measure in ((half, ~half), (~half, half)):
        weight = max(WEIGHTS, key=lambda w: amex_metric(y[choose], rank_blend(lgbm[choose], gru[choose], w)))
        blend = rank_blend(lgbm[measure], gru[measure], weight)
        checked.append({"gru_weight": float(weight), "gain_over_lgbm": amex_metric(y[measure], blend)
                        - amex_metric(y[measure], lgbm[measure])})
    best = int(np.argmax(scores))
    return {"optimistic": True, "gru_weight": float(WEIGHTS[best]), "amex_metric": scores[best],
            "by_gru_weight": {f"{w:.2f}": s for w, s in zip(WEIGHTS, scores)}, "chosen_on_one_half": checked}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("gru_runs", nargs="+", type=Path)
    args = parser.parse_args()
    val = sq.load("val")
    table = pl.read_parquet(LGBM_PREDICTIONS)
    if not np.array_equal(table[sc.IDX].to_numpy(), val.idx) or not np.array_equal(table[sc.TARGET].to_numpy(), val.y):
        raise ValueError("LightGBM and GRU predictions are not for the same customers in the same order")
    y, lgbm = val.y, table["lgbm"].to_numpy()
    runs = {run.name: np.load(run / "val_predictions.npy") for run in args.gru_runs}
    main_name, gru = next(iter(runs.items()))
    average = np.mean(list(runs.values()), axis=0)
    report = {
        "split": "val", "lightgbm": evaluate(y, lgbm), "gru": {name: evaluate(y, p) for name, p in runs.items()},
        "gru_seed_average": evaluate(y, average), "compared_run": main_name,
        "gru_minus_lightgbm": paired_bootstrap(y, lgbm, gru),
        "gru_seed_average_minus_lightgbm": paired_bootstrap(y, lgbm, average),
        "blend_preview": blend_preview(y, lgbm, gru),
        "blend_preview_seed_average": blend_preview(y, lgbm, average),
        "rank_correlation": float(np.corrcoef(rankdata(lgbm), rankdata(gru))[0, 1]),
    }
    best = rank_blend(lgbm, gru, report["blend_preview"]["gru_weight"])
    report["blend_minus_lightgbm_optimistic"] = paired_bootstrap(y, lgbm, best)
    OUT_FILE.write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
