"""The README and the resume bullets have to match the measured results, and every link to a file has to work."""
import json
import re

import pytest

from ml.amex import results_table
from ml.amex.schema import ROOT

REPORT = json.loads((ROOT / "ml" / "metrics.json").read_text(encoding="utf-8"))
DATASET = json.loads((ROOT / "frontend" / "public" / "data" / "site.json").read_text(encoding="utf-8"))["dataset"]
DOCUMENTS = [ROOT / "README.md", ROOT / "frontend" / "README.md", *sorted((ROOT / "docs").glob("*.md"))]


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def score(model: str, metric: str) -> str:
    return f"{REPORT['models'][model]['metrics'][metric]:.3f}"


def test_readme_table_matches_the_recorded_metrics():
    assert results_table.fill(read("README.md"), REPORT, short=True) == read("README.md")


def test_readme_describes_the_measured_outcome():
    text = " ".join(read("README.md").split())
    for figure in (f"{DATASET['customers']:,} real", f"{DATASET['statements']:,} monthly statements",
                   f"{DATASET['features']} anonymized features", f"once on {REPORT['customers']:,} customers"):
        assert figure in text
    outcome = {name: results_table.verdict(gap["amex_metric"]["interval_95"]) for name, gap in REPORT["differences"].items()}
    assert outcome["ensemble_minus_lightgbm"].startswith("tie") and "The ensemble didn't beat LightGBM" in text
    assert outcome["gru_minus_lightgbm"] == "worse" and "The GRU lost" in text


def test_resume_bullets_match_the_recorded_metrics():
    text = " ".join(read("docs/RESUME_BULLETS.md").split())
    lightgbm, gru, ensemble = (score(name, "amex_metric") for name in ("lightgbm", "gru", "ensemble"))
    assert f"LightGBM scored {lightgbm} on" in text and f"(ROC-AUC {score('lightgbm', 'roc_auc')})" in text
    assert f"GRU {gru} and their ensemble {ensemble}" in text
    assert f"{DATASET['customers']:,} real" in text and f"on {REPORT['customers']:,} held-out" in text
    assert f"{DATASET['statements'] / 1e6:.1f} million monthly statements" in text


@pytest.mark.parametrize("document", DOCUMENTS, ids=lambda path: path.relative_to(ROOT).as_posix())
def test_links_to_files_work(document):
    links = re.findall(r"\]\(([^)\s]+)\)", document.read_text(encoding="utf-8"))
    files = [link.split("#")[0] for link in links if not re.match(r"https?:|#", link)]
    assert [name for name in files if name and not (document.parent / name).exists()] == []
