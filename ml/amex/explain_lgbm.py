"""Explain the LightGBM model with SHAP values on a fixed random sample of customers.

Run from the repo root:
  python -m ml.amex.explain_lgbm                 (validation customers, writes shap_report.json)
  python -m ml.amex.explain_lgbm --split test    (test customers, for publishing; writes shap_report_test.json)

This only describes the finished model. Nothing in the model, the thresholds or the blend may be changed because of it.

Uses LightGBM's own TreeSHAP (pred_contrib), the exact algorithm behind shap.TreeExplainer. Values are in log-odds.
A customer's contributions are added up by feature group, which gives reasons such as "Delinquency features ↑".
"""
import argparse
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np

from ml.amex import features as ft
from ml.amex import schema as sc
from ml.amex.memory import require_free_memory

MODEL_DIR = sc.ROOT / "models" / "lgbm"
SAMPLE = 10_000
SEED = 42
BATCH = 1_000
HISTORY = "Statement history"  # n_statements belongs to no anonymized group


def statement_feature(name: str) -> str:
    """P_2_last_minus_first -> P_2"""
    return name if name == "n_statements" else "_".join(name.split("_")[:2])


def group_name(name: str) -> str:
    return HISTORY if name == "n_statements" else sc.FEATURE_GROUPS[name[0]]


def shap_values(booster: lgb.Booster, X: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Return (customers x features, base value of each customer)."""
    blocks = []
    for start in range(0, len(X), BATCH):
        require_free_memory()
        blocks.append(booster.predict(X[start:start + BATCH], pred_contrib=True).astype(np.float32))
    values = np.concatenate(blocks)
    return values[:, :-1], values[:, -1]


def sum_by(values: np.ndarray, keys: list[str]) -> dict[str, np.ndarray]:
    keys_array = np.array(keys)
    return {k: values[:, keys_array == k].sum(axis=1) for k in dict.fromkeys(keys)}


def global_importance(values: np.ndarray, keys: list[str]) -> list[dict]:
    """Mean absolute contribution per key, after adding up each customer's contributions within the key."""
    mean = {k: float(np.abs(v).mean()) for k, v in sum_by(values, keys).items()}
    return [{"name": k, "mean_abs_shap": v} for k, v in sorted(mean.items(), key=lambda item: -item[1])]


def reasons(values: np.ndarray, names: list[str], top: int = 3) -> list[list[str]]:
    """The groups that moved each customer's score most, with the direction: ↑ raises risk, ↓ lowers it."""
    groups = sum_by(values, [group_name(n) for n in names])
    labels, totals = list(groups), np.column_stack(list(groups.values()))
    order = np.argsort(-np.abs(totals), axis=1)[:, :top]
    return [[f"{labels[j]} features {'↑' if totals[i, j] > 0 else '↓'}" for j in row if totals[i, j] != 0]
            for i, row in enumerate(order)]


def explain(split: str, model_dir: Path = MODEL_DIR) -> dict:
    require_free_memory()
    booster = lgb.Booster(model_file=model_dir / "model.txt")
    X, _, _, names, _ = ft.load_matrix(split)
    rows = np.sort(np.random.default_rng(SEED).choice(len(X), SAMPLE, replace=False))
    sample = np.asarray(X[rows])
    values, base = shap_values(booster, sample)
    gap = np.abs(values.sum(axis=1) + base - booster.predict(sample, raw_score=True)).max()
    if gap > 1e-2:
        raise ValueError(f"SHAP values do not add up to the model score (largest gap {gap:.4f})")

    report = {
        "split": split, "customers": SAMPLE, "seed": SEED, "unit": "mean absolute SHAP value, log-odds",
        "groups": global_importance(values, [group_name(n) for n in names]),
        "statement_features": global_importance(values, [statement_feature(n) for n in names]),
        "model_features": global_importance(values, names),
    }
    name = "shap_report.json" if split == "val" else f"shap_report_{split}.json"
    (model_dir / name).write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--split", choices=["val", "test"], default="val")
    report = explain(parser.parse_args().split)
    for level, count in (("groups", 6), ("statement_features", 20), ("model_features", 20)):
        print(f"\n{level}")
        for row in report[level][:count]:
            print(f"  {row['name']:28s} {row['mean_abs_shap']:.4f}")
    for prefix, group in sc.FEATURE_GROUPS.items():
        top = [r for r in report["statement_features"] if r["name"].startswith(f"{prefix}_")][:5]
        print(f"\nTop {group}: " + ", ".join(f"{r['name']} {r['mean_abs_shap']:.3f}" for r in top))


if __name__ == "__main__":
    main()
