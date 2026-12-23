"""The final evaluation: LightGBM, the GRU and the ensemble on the held-out test split. Meant to run once.

Run from the repo root:
  python -m ml.amex.evaluate --split val     (rehearsal, writes only to models/ensemble/)
  python -m ml.amex.evaluate --split test    (writes ml/metrics.json; refuses to run twice)

The choices are fixed in docs/PHASE4_PLAN.md. Only aggregate numbers are written to ml/metrics.json. Predictions per
customer stay in models/ensemble/ (not in git).
"""
import argparse
import datetime as dt
import hashlib
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import polars as pl
from sklearn.metrics import brier_score_loss, precision_recall_curve, roc_curve

from ml.amex import schema as sc
from ml.amex.ensemble import GRU_RUNS, GRU_WEIGHT, LGBM_DIR, Ensemble
from ml.amex.memory import MemoryTracker, require_free_memory
from ml.amex.metrics import calibration_table, evaluate

PLAN = sc.ROOT / "docs" / "PHASE4_PLAN.md"
METRICS_FILE = sc.ROOT / "ml" / "metrics.json"
LOCAL_DIR = sc.ROOT / "models" / "ensemble"
REPEATS, SEED, THREADS = 1000, 42, 6
NOTE = "Probabilities are relative to this subsampled dataset, not real default rates."
DIFFERENCES = {"ensemble_minus_lightgbm": ("ensemble", "lightgbm"), "gru_minus_lightgbm": ("gru", "lightgbm")}


def scalar_metrics(y, score, raw=None, calibrated=None) -> dict[str, float]:
    """Ranking metrics use the score before calibration. raw and calibrated are probabilities, when the model has them."""
    full = evaluate(y, score)
    result = {k: full[k] for k in ("amex_metric", "normalized_gini", "top4_capture", "roc_auc", "pr_auc")}
    for name in ("top_4pct", "top_10pct"):
        for kind in ("precision", "recall"):
            result[f"{kind}_{name}"] = full[f"{name}_customers"][kind]
    for name, probability in (("brier_uncalibrated", raw), ("brier_calibrated", calibrated)):
        if probability is not None:
            result[name] = float(brier_score_loss(y, probability))
    return result


def bootstrap(y, models: dict[str, dict], repeats: int = REPEATS, seed: int = SEED) -> list[dict[str, dict]]:
    """Every metric of every model on resampled customers. All models see the same customers in each resample."""
    def once(i: int) -> dict[str, dict]:
        rows = np.random.default_rng([seed, i]).integers(0, len(y), len(y))
        return {name: scalar_metrics(y[rows], **{k: v[rows] for k, v in m.items()}) for name, m in models.items()}

    with ThreadPoolExecutor(THREADS) as pool:
        return list(pool.map(once, range(repeats)))


def interval(values) -> list[float]:
    return [float(v) for v in np.percentile(values, [2.5, 97.5])]


def compare(observed: dict, samples: list[dict], candidate: str, baseline: str) -> dict[str, dict]:
    """Candidate minus baseline for every metric both models have."""
    result = {}
    for metric in observed[candidate]:
        if metric in observed[baseline]:
            gains = [s[candidate][metric] - s[baseline][metric] for s in samples]
            result[metric] = {"observed": observed[candidate][metric] - observed[baseline][metric],
                              "mean": float(np.mean(gains)), "interval_95": interval(gains)}
    return result


def curves(y, score) -> dict[str, list[float]]:
    """ROC and PR curves on fixed grids, so no point describes a single customer."""
    fpr, tpr, _ = roc_curve(y, score)
    precision, recall, _ = precision_recall_curve(y, score)
    return {"tpr": np.interp(ROC_GRID, fpr, tpr).round(5).tolist(),
            "precision": np.interp(RECALL_GRID, recall[::-1], precision[::-1]).round(5).tolist()}


ROC_GRID = np.round(np.concatenate([np.arange(0, 0.05, 0.0025), np.arange(0.05, 1.0001, 0.01)]), 4)
RECALL_GRID = np.round(np.arange(0.01, 1.0001, 0.01), 2)
THRESHOLDS = np.round(np.arange(0.01, 0.9901, 0.01), 2)


def threshold_table(y, probability) -> dict[str, list]:
    """What flagging every customer at or above each probability would find."""
    flagged = [probability >= t for t in THRESHOLDS]
    found = [int(y[f].sum()) for f in flagged]
    counts = [int(f.sum()) for f in flagged]
    return {"flagged": counts, "defaults_found": found,
            "precision": [round(d / n, 5) if n else None for d, n in zip(found, counts)],
            "recall": [round(d / int(y.sum()), 5) for d in found]}


def build_report(split: str, y, lgbm, gru, ensemble: Ensemble, repeats: int = REPEATS) -> dict:
    models = {
        "lightgbm": {"score": lgbm, "raw": lgbm, "calibrated": ensemble.lgbm_probability(lgbm)},
        "gru": {"score": gru, "raw": gru},
        "ensemble": {"score": ensemble.score(lgbm, gru), "calibrated": ensemble.probability(lgbm, gru)},
    }
    observed = {name: scalar_metrics(y, **m) for name, m in models.items()}
    samples = bootstrap(y, models, repeats)
    report = {
        "split": split, "dataset": "American Express Default Prediction (Kaggle), held-out labelled customers",
        "customers": len(y), "default_rate": float(y.mean()), "plan": "docs/PHASE4_PLAN.md", "note": NOTE,
        "gru_weight": GRU_WEIGHT, "bootstrap": {"repeats": repeats, "seed": SEED},
        "models": {}, "differences": {n: compare(observed, samples, *pair) for n, pair in DIFFERENCES.items()},
        "curves": {"false_positive_rate": ROC_GRID.tolist(), "recall": RECALL_GRID.tolist()},
        "thresholds": {"probability": THRESHOLDS.tolist()},
    }
    for name, m in models.items():
        probability = m.get("calibrated", m.get("raw"))
        report["models"][name] = {
            "metrics": observed[name],
            "intervals_95": {k: interval([s[name][k] for s in samples]) for k in observed[name]},
            "probability": "calibrated" if "calibrated" in m else "uncalibrated",
            "calibration": calibration_table(y, probability),
        }
        report["curves"][name] = curves(y, m["score"])
        report["thresholds"][name] = threshold_table(y, probability)
    return report


def to_json(report: dict) -> str:
    """Indented JSON with each list of numbers on one line."""
    text = json.dumps(report, indent=2)
    return re.sub(r"\[[^\[\]{}]*\]", lambda m: re.sub(r"\s+", " ", m[0]), text) + "\n"


def check_models(plan: Path = PLAN, root: Path = sc.ROOT) -> None:
    """Stop if a model is not the one whose fingerprint was written down before the test."""
    listed = re.findall(r"\| `(models/[^`]+)` \| `([0-9a-f]{64})` \|", plan.read_text(encoding="utf-8"))
    if len(listed) != 1 + len(GRU_RUNS):
        raise ValueError(f"Expected {1 + len(GRU_RUNS)} model fingerprints in {plan}")
    for name, expected in listed:
        if hashlib.sha256((root / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"{name} is not the model fixed in {plan.name}")


def committed_version() -> str:
    """The current commit. Stops if the code or the plan has uncommitted changes."""
    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=sc.ROOT, check=True, capture_output=True, text=True).stdout.strip()

    if git("status", "--porcelain", "--", "ml/amex", "docs/PHASE4_PLAN.md"):
        raise SystemExit("Commit the code and the plan before evaluating the test split")
    return git("rev-parse", "HEAD")


def predict(split: str) -> pl.DataFrame:
    """Score the split with the saved models: one row per customer, with both GRU seeds averaged."""
    import lightgbm as lgb
    import torch

    from ml.amex import features as ft
    from ml.amex import sequences as sq
    from ml.amex import train_gru as tg

    X, y, idx, _, _ = ft.load_matrix(split)
    data = sq.load(split)
    if not np.array_equal(idx, data.idx) or not np.array_equal(y, data.y):
        raise ValueError("The feature table and the sequences are not for the same customers in the same order")
    lgbm = lgb.Booster(model_file=LGBM_DIR / "model.txt").predict(X)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    runs = []
    for run in GRU_RUNS:
        saved = torch.load(run / "best.pt", map_location=device, weights_only=True)
        model = tg.build_model(saved["config"], saved["n_channels"], saved["n_categorical"]).to(device)
        model.load_state_dict(saved["model"])
        runs.append(tg.predict(model, data, device))
    return pl.DataFrame({sc.IDX: idx, sc.TARGET: y, "lgbm": lgbm, "gru": np.mean(runs, axis=0)})


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--split", choices=["val", "test"], required=True)
    split = parser.parse_args().split
    predictions = LOCAL_DIR / f"{split}_predictions.parquet"
    commit = committed_version() if split == "test" else None
    if split == "test" and predictions.exists():
        raise SystemExit(f"The test split was already evaluated ({predictions}). It is meant to be used once.")
    check_models()
    require_free_memory()
    ensemble = Ensemble.load()
    with MemoryTracker() as memory:
        table = predict(split)
        table.write_parquet(predictions)
        report = build_report(split, *(table[c].to_numpy() for c in (sc.TARGET, "lgbm", "gru")), ensemble)
        peak, free = memory.lap()
    if split == "test":
        report = {"evaluated_on": dt.date.today().isoformat(), "code_commit": commit, **report}
    out = METRICS_FILE if split == "test" else LOCAL_DIR / "val_rehearsal.json"
    out.write_text(to_json(report), encoding="utf-8", newline="\n")
    print(f"Wrote {out} | peak {peak:.2f} GiB | lowest free RAM {free:.2f} GiB")


if __name__ == "__main__":
    main()
