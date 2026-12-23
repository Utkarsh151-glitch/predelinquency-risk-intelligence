"""Pack everything the live scoring function needs into models/serving/, for the PRIVATE model repository.

Run from the repo root:  python -m ml.amex.serving_export

Holds the trained models, the illustrative customers, and for the first 1,000 of them the features and scores that
Python computes, so the function's TypeScript code can be compared with it. Nothing here may be published: it is not in
git, and a test checks that none of it ends up in the public site.

The ensemble ranks new scores against 1,001 percentiles instead of all 68,837 validation scores, so that no real
customer's score leaves this computer. docs/SYNTHETIC_DEMO.md describes the difference.
"""
import gzip
import json
import math
import shutil

import numpy as np
import polars as pl

from app.config import HIGH_RISK, MEDIUM_RISK
from app.scoring import GRU_FILES, Scorer
from ml.amex import schema as sc
from ml.amex.ensemble import FIELDS, GRU_WEIGHT, LGBM_DIR, Ensemble
from ml.amex.explain_lgbm import group_name, shap_values, sum_by
from ml.amex.features import aggregate
from ml.amex.memory import require_free_memory
from ml.amex.sequences import transform
from ml.amex.synthetic import STATEMENTS_FILE, main_features, training_customers

OUT_DIR = sc.ROOT / "models" / "serving"
VAL_PREDICTIONS = sc.ROOT / "models" / "ensemble" / "val_predictions.parquet"
POINTS = 1001
PARITY_CUSTOMERS = 1000
FEATURES_PER_GROUP = 3
LIMITS = (0.01, 0.99)


def summarize(scores: np.ndarray, percentiles: np.ndarray, points: int = POINTS) -> tuple[np.ndarray, np.ndarray]:
    """Keep evenly spaced points of a long table of scores and their percentiles, including both ends."""
    keep = np.unique(np.round(np.linspace(0, len(scores) - 1, points)).astype(int))
    return scores[keep], percentiles[keep]


def percentile_ensemble(full: Ensemble) -> Ensemble:
    arrays = {name: full.arrays[name] for name in FIELDS}
    for model in ("lgbm", "gru"):
        arrays[f"{model}_scores"], arrays[f"{model}_percentiles"] = summarize(
            arrays[f"{model}_scores"], arrays[f"{model}_percentiles"])
    return Ensemble(**arrays)


def difference(full: Ensemble, summary: Ensemble, lgbm: np.ndarray, gru: np.ndarray) -> dict:
    gap = np.abs(full.probability(lgbm, gru) - summary.probability(lgbm, gru))
    return {"customers": len(gap), "share_over_0.00001": float((gap > 1e-5).mean()), "largest": float(gap.max())}


def history_features() -> list[str]:
    """The most important features of each group, for the history charts. They include every slider."""
    site = json.loads((sc.ROOT / "frontend" / "public" / "data" / "site.json").read_text())
    return [f["name"] for group in site["drivers"]["groups"] for f in group["top"][:FEATURES_PER_GROUP]]


def limits(features: list[str]) -> dict[str, list[float]]:
    """1st and 99th percentile over all statements of the training split, rounded inwards to four decimals."""
    parts, keep = training_customers()
    values = pl.scan_parquet(parts).join(keep.lazy(), on=sc.IDX, how="semi").select(features).collect()
    low, high = LIMITS
    return {f: [math.ceil(values[f].quantile(low, "linear") * 1e4) / 1e4, math.floor(values[f].quantile(high, "linear") * 1e4) / 1e4]
            for f in features}


def main() -> None:
    require_free_memory()
    scorer = Scorer()
    statements = pl.read_parquet(STATEMENTS_FILE)
    order = [*scorer.numeric, *sc.CATEGORICAL]
    statements = statements.select(sc.IDX, sc.DATE, *order).sort(sc.IDX, sc.DATE)
    counts = statements.group_by(sc.IDX, maintain_order=True).len()["len"].to_list()

    val = pl.read_parquet(VAL_PREDICTIONS)
    lgbm, gru = val["lgbm"].to_numpy(), val["gru"].to_numpy()
    ensemble = percentile_ensemble(scorer.ensemble)
    blend = np.sort(ensemble.score(lgbm, gru))
    blend_table = summarize(blend, (np.arange(len(blend)) + 0.5) / len(blend))
    a = ensemble.arrays
    features = history_features()
    sliders = main_features()
    if not set(sliders) <= set(features):
        raise ValueError("A slider has no history chart")
    groups = [group_name(n) for n in scorer.names]

    shutil.rmtree(OUT_DIR, ignore_errors=True)
    (OUT_DIR / "parity").mkdir(parents=True)
    shutil.copy(LGBM_DIR / "model.txt", OUT_DIR / "lgbm.txt")
    for i, path in enumerate(GRU_FILES):
        shutil.copy(path, OUT_DIR / f"gru{i}.onnx")
    meta = {
        "numeric": scorer.numeric, "categorical": list(sc.CATEGORICAL), "prep": scorer.preprocess, "weight": GRU_WEIGHT,
        "percentiles": {"lightgbm": [a["lgbm_scores"].tolist(), a["lgbm_percentiles"].tolist()],
                        "gru": [a["gru_scores"].tolist(), a["gru_percentiles"].tolist()],
                        "ensemble": [v.tolist() for v in blend_table]},
        "calibration": {"lightgbm": [a["lgbm_x"].tolist(), a["lgbm_y"].tolist()],
                        "ensemble": [a["blend_x"].tolist(), a["blend_y"].tolist()]},
        "cutoffs": {"medium": MEDIUM_RISK, "high": HIGH_RISK}, "groups": groups, "group_names": sorted(set(groups)),
        "features": [{"name": f, "group": sc.FEATURE_GROUPS[f[0]], "limits": v} for f, v in limits(features).items()],
        "sliders": sliders, "counts": counts,
    }
    (OUT_DIR / "meta.json").write_text(json.dumps(meta), encoding="utf-8")
    statements.select(pl.col(order).cast(pl.Float32)).to_numpy().astype("<f4").tofile(OUT_DIR / "statements.f32")
    statements[sc.DATE].cast(pl.Int32).to_numpy().astype("<i4").tofile(OUT_DIR / "days.i32")

    sample = statements.filter(pl.col(sc.IDX) < PARITY_CUSTOMERS)
    X = aggregate(sample).select(pl.col(scorer.names).cast(pl.Float32)).to_numpy()
    x, c, _, _ = transform(sample, scorer.preprocess)
    lg, gr = scorer.booster.predict(X), scorer._gru(sample)
    scores = np.column_stack([ensemble.lgbm_probability(lg), gr, ensemble.probability(lg, gr)])
    reasons = sum_by(shap_values(scorer.booster, X)[0], groups)
    expected = {"features.f32": X.astype("<f4"), "x.f32": x.astype("<f4"), "c.i32": c.astype("<i4"),
                "scores.f64": scores.astype("<f8"),
                "reasons.f64": np.column_stack([reasons[g] for g in meta["group_names"]]).astype("<f8")}
    for name, array in expected.items():
        (OUT_DIR / "parity" / f"{name}.gz").write_bytes(gzip.compress(array.tobytes(order="C"), 6, mtime=0))

    size = sum(p.stat().st_size for p in OUT_DIR.rglob("*") if p.is_file()) / 1e6
    print(f"{len(counts):,} customers, {len(sample[sc.IDX].unique()):,} for the parity test. {size:.0f} MB in {OUT_DIR}")
    print("Ensemble with 1,001 percentiles against the full table:", difference(scorer.ensemble, ensemble, lgbm, gru))
    print("Slider limits:", {f["name"]: [round(v, 4) for v in f["limits"]] for f in meta["features"] if f["name"] in sliders})


if __name__ == "__main__":
    main()
