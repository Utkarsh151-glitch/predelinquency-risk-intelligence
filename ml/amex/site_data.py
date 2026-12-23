"""Write the one data file the public site reads: frontend/public/data/site.json.

Run from the repo root:  python -m ml.amex.site_data

Everything comes from ml/metrics.json, the SHAP report on test customers, the converted dataset and the test predictions
saved by the one evaluation run. The file holds totals, rates and curve points only, and nothing about a single customer.
No model is run here. The predictions are only counted, and they must reproduce the published threshold table first.
"""
import json
from pathlib import Path

import numpy as np
import polars as pl

from ml.amex import schema as sc
from ml.amex.ensemble import Ensemble
from ml.amex.evaluate import LOCAL_DIR, METRICS_FILE, threshold_table, to_json
from ml.amex.explain_lgbm import HISTORY, MODEL_DIR, group_name
from ml.amex.splits import load_splits
from ml.amex.summary import NEGATIVE_KEEP_RATE

OUTPUT = sc.ROOT / "frontend" / "public" / "data" / "site.json"
MODELS = ("lightgbm", "gru", "ensemble")
WEIGHT = round(1 / NEGATIVE_KEEP_RATE)
BINS = 10
TOP_FEATURES = 5
Z95 = 1.959963984540054


def wilson(successes: int, n: int) -> tuple[float, float]:
    """95% interval for a rate. Unlike the simple formula, it also works for rates near 0 and 1."""
    rate, z2 = successes / n, Z95 ** 2
    middle = (rate + z2 / (2 * n)) / (1 + z2 / n)
    half = Z95 * np.sqrt(rate * (1 - rate) / n + z2 / (4 * n * n)) / (1 + z2 / n)
    return max(0.0, float(middle - half)), min(1.0, float(middle + half))


def model_results(report: dict) -> dict:
    return {name: {metric: {"value": value, "interval": report["models"][name]["intervals_95"][metric]}
                   for metric, value in report["models"][name]["metrics"].items()} for name in MODELS}


def differences(report: dict) -> dict:
    return {name: {metric: {"value": gap["observed"], "interval": gap["interval_95"]}
                   for metric, gap in report["differences"][f"{name}_minus_lightgbm"].items()}
            for name in ("ensemble", "gru")}


def curves(report: dict, defaults: int) -> dict:
    """The published curve points, plus where the riskiest 4% and 10% of customers sit on them."""
    source = report["curves"]
    result = {"false_positive_rate": source["false_positive_rate"], "recall": source["recall"]}
    for name in MODELS:
        metrics, top = report["models"][name]["metrics"], []
        for share, key in ((0.04, "top_4pct"), (0.10, "top_10pct")):
            precision, recall = metrics[f"precision_{key}"], metrics[f"recall_{key}"]
            false_alarms = recall * defaults * (1 - precision) / precision
            top.append({"share": share, "precision": precision, "recall": recall,
                        "false_positive_rate": false_alarms / (report["customers"] - defaults)})
        result[name] = {**source[name], "top": top}
    return result


def confusion(flagged, found, customers: int, defaults: int, weight: int) -> dict:
    """The four counts at each cut-off, with every non-defaulter counted `weight` times."""
    tp, fp = np.array(found), (np.array(flagged) - np.array(found)) * weight
    fn, tn = defaults - tp, (customers - defaults) * weight - fp
    total = defaults + (customers - defaults) * weight
    return {"tp": tp.tolist(), "fp": fp.tolist(), "fn": fn.tolist(), "tn": tn.tolist(),
            "flagged_share": ((tp + fp) / total).round(5).tolist(),
            "precision": [round(float(t / (t + f)), 5) if t + f else None for t, f in zip(tp, fp)],
            "recall": (tp / defaults).round(5).tolist()}


def thresholds(report: dict, defaults: int) -> dict:
    source = report["thresholds"]
    result = {"probability": source["probability"], "weight": WEIGHT}
    for name in MODELS:
        args = source[name]["flagged"], source[name]["defaults_found"], report["customers"], defaults
        result[name] = {"raw": confusion(*args, 1), "weighted": confusion(*args, WEIGHT)}
    return result


def calibration_bins(y, probability, bins: int = BINS) -> list[dict]:
    """Bins of equal width, so their sizes show how predictions are spread."""
    index = np.minimum((probability * bins).astype(int), bins - 1)
    result = []
    for i in range(bins):
        inside = index == i
        n, found = int(inside.sum()), int(y[inside].sum())
        rates = {"predicted": float(probability[inside].mean()), "observed": found / n,
                 "interval": list(wilson(found, n))} if n else {"predicted": None, "observed": None, "interval": None}
        result.append({"from": i / bins, "to": (i + 1) / bins, "customers": n, **rates})
    return result


def calibration(report: dict, predictions: pl.DataFrame, ensemble: Ensemble) -> dict:
    y, lgbm, gru = (predictions[c].to_numpy() for c in (sc.TARGET, "lgbm", "gru"))
    probabilities = {"lightgbm": ensemble.lgbm_probability(lgbm), "ensemble": ensemble.probability(lgbm, gru)}
    for name, probability in probabilities.items():
        if threshold_table(y, probability) != report["thresholds"][name]:
            raise ValueError(f"The saved {name} predictions don't reproduce ml/metrics.json")
    return {name: calibration_bins(y, probability) for name, probability in probabilities.items()}


def drivers(shap: dict) -> dict:
    if shap["split"] != "test":
        raise ValueError("Only test-set explanations may be published")
    features: dict[str, list] = {}
    for item in shap["statement_features"]:  # sorted, largest first
        features.setdefault(group_name(item["name"]), []).append(item)
    return {"customers": shap["customers"], "unit": shap["unit"],
            "groups": [{**group, "top": [] if group["name"] == HISTORY else features[group["name"]][:TOP_FEATURES]}
                       for group in shap["groups"]]}


def dataset(customers: pl.DataFrame, statements: pl.LazyFrame, splits: dict[str, int]) -> dict:
    columns = [c for c in statements.collect_schema().names() if c not in (sc.IDX, sc.DATE)]
    stats = statements.select(
        pl.len().alias("rows"), pl.col(sc.DATE).min().alias("first"), pl.col(sc.DATE).max().alias("last"),
        *[pl.col(c).null_count().alias(f"null|{c}") for c in columns],
    ).collect(engine="streaming").row(0, named=True)
    groups = []
    for prefix, name in sc.FEATURE_GROUPS.items():
        rates = [stats[f"null|{c}"] / stats["rows"] for c in columns if c.startswith(f"{prefix}_")]
        groups.append({"name": name, "features": len(rates), "average_missing": sum(rates) / len(rates),
                       "over_half_missing": sum(r > 0.5 for r in rates)})
    lengths = customers.group_by("n_statements").agg(pl.len().alias("n"), pl.col(sc.TARGET).cast(pl.Int64).sum().alias("d"))
    defaults = int(customers[sc.TARGET].sum())
    others = customers.height - defaults
    return {
        "customers": customers.height, "statements": stats["rows"], "first": str(stats["first"]), "last": str(stats["last"]),
        "defaults": defaults, "non_defaults": others, "default_rate": defaults / customers.height,
        "weighted_default_rate": defaults / (defaults + others * WEIGHT),
        "features": len(columns), "numeric_features": len(sc.numeric_features(columns)), "splits": splits,
        "statements_per_customer": [{"statements": k, "customers": n, "default_rate": d / n, "interval": list(wilson(d, n))}
                                    for k, n, d in lengths.sort("n_statements").iter_rows()],
        "missing_by_group": sorted(groups, key=lambda g: -g["average_missing"]),
    }


def build(report: dict, predictions: pl.DataFrame, ensemble: Ensemble, shap: dict, data: dict) -> dict:
    if report["split"] != "test":
        raise ValueError("The public site shows test results only")
    defaults = int(predictions[sc.TARGET].sum())
    return {
        "schema_version": 1,
        "evaluation": {"evaluated_on": report["evaluated_on"], "code_commit": report["code_commit"],
                       "customers": report["customers"], "defaults": defaults, "default_rate": report["default_rate"],
                       "gru_weight": report["gru_weight"], "bootstrap_repeats": report["bootstrap"]["repeats"],
                       "probability_note": report["note"]},
        "models": model_results(report), "differences": differences(report), "curves": curves(report, defaults),
        "thresholds": thresholds(report, defaults), "calibration": calibration(report, predictions, ensemble),
        "drivers": drivers(shap), "dataset": data,
    }


def main(output: Path = OUTPUT) -> None:
    report = json.loads(METRICS_FILE.read_text(encoding="utf-8"))
    splits = {name: len(ids) for name, ids in load_splits().items()}
    data = dataset(pl.read_parquet(sc.CUSTOMERS_PARQUET), pl.scan_parquet(sc.STATEMENTS_DIR / "*.parquet"), splits)
    shap = json.loads((MODEL_DIR / "shap_report_test.json").read_text(encoding="utf-8"))
    site = build(report, pl.read_parquet(LOCAL_DIR / "test_predictions.parquet"), Ensemble.load(), shap, data)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(to_json(site), encoding="utf-8", newline="\n")
    print(f"Wrote {output} ({output.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
