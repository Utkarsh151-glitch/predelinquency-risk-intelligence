import json
from pathlib import Path
from typing import Dict

ROOT_DIR = Path(__file__).resolve().parents[1]
METRICS_PATH = ROOT_DIR / "ml" / "metrics.json"


def get_model_metrics() -> Dict:
    # Measured once on the test split and written by ml/amex/evaluate.py.
    return json.loads(METRICS_PATH.read_text(encoding="utf-8"))
