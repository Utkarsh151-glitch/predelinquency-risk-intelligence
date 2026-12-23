import json

import numpy as np
import pytest

from ml.amex import evaluate as ev
from ml.amex import final_plots, results_table
from ml.amex import schema as sc
from ml.amex.ensemble import Ensemble


@pytest.fixture(scope="module")
def report():
    rng = np.random.default_rng(8)
    y = (rng.random(3000) < 0.26).astype(int)
    lgbm, gru = (1 / (1 + np.exp(-(4 * y - 2 + 2 * rng.normal(size=3000)))) for _ in range(2))
    return ev.build_report("synthetic", y, lgbm, gru, Ensemble.fit(y, lgbm, gru), repeats=20)


def test_plots_are_written(report, tmp_path):
    final_plots.draw(report, tmp_path / "figures")
    for name in ("roc.png", "pr.png", "calibration.png"):
        assert (tmp_path / "figures" / name).read_bytes().startswith(b"\x89PNG")


def test_table_shows_the_measured_numbers(report):
    table = results_table.results_markdown(report)
    for model in report["models"].values():
        assert f"{model['metrics']['amex_metric']:.4f}" in table
    assert table.count("not applicable") == 2


def test_short_table_keeps_all_models_and_the_main_comparison(report):
    table = results_table.results_markdown(report, short=True)
    for model in report["models"].values():
        assert f"{model['metrics']['amex_metric']:.4f}" in table
    assert "Ensemble − LightGBM" in table and "GRU − LightGBM" in table
    assert len(table) < len(results_table.results_markdown(report))


def test_fill_replaces_only_the_marked_part(report):
    document = f"top\n{results_table.START}\nold numbers\n{results_table.END}\nbottom\n"
    filled = results_table.fill(document, report)
    assert filled.startswith("top\n") and filled.endswith("\nbottom\n") and "old numbers" not in filled
    assert results_table.fill(filled, report) == filled


def test_an_interval_around_zero_is_a_tie():
    assert results_table.verdict([-0.001, 0.004]).startswith("tie")
    assert results_table.verdict([0.001, 0.004]) == "better"
    assert results_table.verdict([-0.004, -0.001]) == "worse"


def test_model_card_matches_the_recorded_metrics():
    card = (sc.ROOT / "docs" / "MODEL_CARD.md").read_text(encoding="utf-8")
    recorded = json.loads((sc.ROOT / "ml" / "metrics.json").read_text(encoding="utf-8"))
    assert recorded["split"] == "test"
    assert results_table.fill(card, recorded) == card
