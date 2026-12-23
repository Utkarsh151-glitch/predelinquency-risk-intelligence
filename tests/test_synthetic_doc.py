"""The figures in docs/SYNTHETIC_DEMO.md have to match the checks they come from."""
import json

from ml.amex.schema import ROOT

DOC = " ".join((ROOT / "docs" / "SYNTHETIC_DEMO.md").read_text(encoding="utf-8").split())
CHECKS = json.loads((ROOT / "docs" / "synthetic_checks.json").read_text())


def test_privacy_figures():
    for name, key in (("Latest statement", "latest_statement"), ("Whole history", "whole_history")):
        found = CHECKS["privacy"][key]
        assert f"| {name} | {found['limit']:.3f} | {found['closest']:.3f} | **{found['closer_than_limit']} of 2,000**" in DOC


def test_realism_figures():
    made, real = CHECKS["realism"]["generated_vs_real"], CHECKS["realism"]["real_vs_real"]
    for key, digits in (("numeric_distribution", 3), ("missing_rate", 4), ("category_shares", 3),
                        ("correlation_between_features", 3), ("correlation_with_previous_month", 3)):
        assert f"| {made[key]['typical']:.{digits}f} | {real[key]['typical']:.{digits}f} |" in DOC
    assert f"ROC-AUC {CHECKS['realism']['told_apart_auc']['generated_vs_real']:.4f}" in DOC
    assert f"ratio {made['size_of_monthly_change_ratio']['typical']:.2f}" in DOC


def test_risk_bands():
    for name, key in (("LightGBM", "lightgbm"), ("GRU", "gru"), ("Ensemble", "ensemble")):
        bands = [" / ".join(f"{CHECKS['scores'][key][side][band] * 100:.1f}%" for band in ("LOW", "MEDIUM", "HIGH"))
                 for side in ("generated_bands", "test_bands")]
        assert f"| {name} | {bands[0]} | {bands[1]} |" in DOC
        assert f"{CHECKS['scores'][key]['largest_gap_in_distribution']:.2f} for" in DOC
