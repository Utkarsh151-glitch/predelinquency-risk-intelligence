"""Tune and train the LightGBM baseline. Fits on train, early-stops and tunes on validation.

Run from the repo root:  python -m ml.amex.train_lgbm

Tuning changes one setting at a time and keeps the value with the best weighted AmEx metric on validation. Finished
trials are saved, so an interrupted run continues where it stopped. Everything goes to models/lgbm/ (not in git).
The test split is never read here.
"""
import json
import time
from pathlib import Path

import lightgbm as lgb
import numpy as np
import polars as pl

from ml.amex import features as ft
from ml.amex import schema as sc
from ml.amex.memory import MemoryTracker, require_free_memory
from ml.amex.metrics import NEGATIVE_WEIGHT, amex_metric, evaluate

OUT_DIR = sc.ROOT / "models" / "lgbm"
SEED = 42
MAX_ROUNDS = 6000
PATIENCE = 200

BASE = {
    "objective": "binary", "metric": "none", "learning_rate": 0.05, "num_leaves": 63, "min_data_in_leaf": 100,
    "feature_fraction": 0.2, "bagging_fraction": 0.8, "bagging_freq": 1, "lambda_l2": 2.0, "scale_pos_weight": 1.0,
    "max_bin": 255, "bin_construct_sample_cnt": 50_000, "feature_pre_filter": False,
    "seed": SEED, "deterministic": True, "force_col_wise": True, "num_threads": 8, "verbosity": -1,
}
# Weighting non-defaults by 20 is the same as weighting defaults by 1/20.
WEIGHTED = {"scale_pos_weight": 1 / NEGATIVE_WEIGHT}
STEPS = [
    ("num_leaves", [31, 127]),
    ("min_data_in_leaf", [1000]),
    ("lambda_l2", [20.0]),
    ("feature_fraction", [0.1]),
    ("learning_rate", [0.025]),
]


def amex_eval(score, dataset):
    return "amex", amex_metric(dataset.get_label(), score), True


def bootstrap_gain(y, baseline, candidate, repeats: int = 500, seed: int = SEED) -> tuple[float, float]:
    """95% interval for how much the candidate's AmEx metric beats the baseline's on resampled customers."""
    rng = np.random.default_rng(seed)
    gains = []
    for _ in range(repeats):
        rows = rng.integers(0, len(y), len(y))
        gains.append(amex_metric(y[rows], candidate[rows]) - amex_metric(y[rows], baseline[rows]))
    low, high = np.percentile(gains, [2.5, 97.5])
    return float(low), float(high)


class Tuner:
    def __init__(self, out_dir: Path = OUT_DIR, features_dir: Path = ft.FEATURES_DIR, base: dict = BASE,
                 max_rounds: int = MAX_ROUNDS, patience: int = PATIENCE) -> None:
        self.out_dir, self.base, self.max_rounds, self.patience = out_dir, base, max_rounds, patience
        X, y, _, names, categorical = ft.load_matrix("train", features_dir)
        X_val, y_val, self.idx_val, _, _ = ft.load_matrix("val", features_dir)
        self.X_val, self.y_val = X_val, y_val
        shared = {"feature_name": names, "categorical_feature": categorical, "params": base}
        self.train = lgb.Dataset(X, y, **shared).construct()
        self.val = lgb.Dataset(X_val, y_val, reference=self.train, **shared).construct()
        self.trials_file = out_dir / "trials.json"
        out_dir.mkdir(parents=True, exist_ok=True)
        self.trials = json.loads(self.trials_file.read_text()) if self.trials_file.exists() else []

    def run(self, changes: dict) -> dict:
        """Train with `changes` applied to the base settings, or return the saved result of the same trial."""
        for trial in self.trials:
            if trial["changes"] == changes:
                return trial
        require_free_memory()
        number, started = len(self.trials), time.perf_counter()
        with MemoryTracker() as memory:
            booster = lgb.train(
                {**self.base, **changes}, self.train, self.max_rounds, valid_sets=[self.val], feval=amex_eval,
                callbacks=[lgb.early_stopping(self.patience, verbose=False)])
            peak, free = memory.lap()
        booster.save_model(self.out_dir / f"trial-{number:02d}.txt", num_iteration=booster.best_iteration)
        trial = {"number": number, "changes": changes, "rounds": booster.best_iteration,
                 "val_amex": booster.best_score["valid_0"]["amex"],
                 "seconds": round(time.perf_counter() - started, 1),
                 "peak_process_gib": round(peak, 2), "min_free_ram_gib": round(free, 2)}
        self.trials.append(trial)
        self.trials_file.write_text(json.dumps(self.trials, indent=2))
        print(json.dumps(trial), flush=True)
        return trial

    def predict(self, trial: dict) -> np.ndarray:
        return lgb.Booster(model_file=self.out_dir / f"trial-{trial['number']:02d}.txt").predict(self.X_val)

    def tune(self, steps=STEPS) -> dict:
        best = self.run({})
        for name, values in steps:
            for value in values:
                best = max(best, self.run({**best["changes"], name: value}), key=lambda t: t["val_amex"])

        # Use class weights only if the gain on validation is larger than chance.
        weighted = self.run({**best["changes"], **WEIGHTED})
        low, high = bootstrap_gain(self.y_val, self.predict(best), self.predict(weighted))
        chosen = weighted if low > 0 else best
        self.weighting = {"unweighted_val_amex": best["val_amex"], "weighted_val_amex": weighted["val_amex"],
                          "gain_95_interval": [low, high], "used": chosen is weighted}
        return chosen

    def save(self, trial: dict) -> dict:
        booster = lgb.Booster(model_file=self.out_dir / f"trial-{trial['number']:02d}.txt")
        booster.save_model(self.out_dir / "model.txt")
        probability = booster.predict(self.X_val)
        pl.DataFrame({sc.IDX: self.idx_val, sc.TARGET: self.y_val, "lgbm": probability}).write_parquet(
            self.out_dir / "val_predictions.parquet")
        report = {"split": "val", "model": "lightgbm", "params": {**self.base, **trial["changes"]},
                  "rounds": trial["rounds"], "class_weighting": self.weighting,
                  "metrics": evaluate(self.y_val, probability)}
        (self.out_dir / "val_report.json").write_text(json.dumps(report, indent=2))
        return report


def main() -> None:
    require_free_memory()
    tuner = Tuner()
    report = tuner.save(tuner.tune())
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
