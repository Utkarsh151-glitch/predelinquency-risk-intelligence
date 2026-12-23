"""Score customers with the trained models on a CPU: LightGBM, the GRU (as ONNX) and the ensemble.

The features and sequences come from the same code that built the training data. The model files are not in git, so a
fresh clone has no scorer until the training steps in docs/MODEL_CARD.md have been run.
"""
import datetime as dt
import json
from pathlib import Path

import lightgbm as lgb
import numpy as np
import onnxruntime as ort
import polars as pl

from app.config import risk_level
from ml.amex import schema as sc
from ml.amex.ensemble import GRU_RUNS, LGBM_DIR, OUT_FILE, Ensemble
from ml.amex.explain_lgbm import group_name, shap_values, sum_by
from ml.amex.features import aggregate
from ml.amex.sequences import SEQUENCES_DIR, STEPS, transform

PREPROCESS_FILE = SEQUENCES_DIR / "preprocess.json"
GRU_FILES = tuple(run / "model.onnx" for run in GRU_RUNS)


class Scorer:
    def __init__(self, lgbm_file: Path = LGBM_DIR / "model.txt", gru_files=GRU_FILES, ensemble_file: Path = OUT_FILE,
                 preprocess_file: Path = PREPROCESS_FILE) -> None:
        for path in (lgbm_file, *gru_files, ensemble_file, preprocess_file):
            if not path.exists():
                raise FileNotFoundError(f"Model file not found: {path}. See docs/MODEL_CARD.md, 'How to reproduce'.")
        self.booster = lgb.Booster(model_file=lgbm_file)
        self.names = self.booster.feature_name()
        self.sessions = [ort.InferenceSession(path, providers=["CPUExecutionProvider"]) for path in gru_files]
        self.ensemble = Ensemble.load(ensemble_file)
        self.preprocess = json.loads(preprocess_file.read_text(encoding="utf-8"))
        # The order of the statement columns decides the order of the model features.
        self.numeric = [n.removesuffix("_last") for n in self.names
                        if n.endswith("_last") and n.removesuffix("_last") not in sc.CATEGORICAL]

    def statements(self, records: list[dict]) -> pl.DataFrame:
        """Turn one customer's statements, written as in the Kaggle CSV, into the table the models use.

        Features that are left out count as missing.
        """
        if not 1 <= len(records) <= STEPS:
            raise ValueError(f"Between 1 and {STEPS} statements are needed, got {len(records)}")
        known = {sc.DATE, *self.numeric, *sc.CATEGORICAL}
        rows = []
        for record in records:
            if unknown := sorted(set(record) - known):
                raise ValueError(f"Unknown features: {', '.join(unknown[:5])}")
            if not record.get(sc.DATE):
                raise ValueError(f"Every statement needs its date in {sc.DATE}")
            row = {sc.IDX: 0, sc.DATE: dt.date.fromisoformat(str(record[sc.DATE]))}
            row.update({c: None if record.get(c) is None else float(record[c]) for c in self.numeric})
            row.update({c: _category(c, record.get(c)) for c in sc.CATEGORICAL})
            rows.append(row)
        types = {sc.IDX: pl.Int32, sc.DATE: pl.Date, **dict.fromkeys(self.numeric, pl.Float32),
                 **dict.fromkeys(sc.CATEGORICAL, pl.Int8)}
        return pl.DataFrame(rows, schema=types)

    def score(self, statements: pl.DataFrame) -> list[dict]:
        """One result per customer_idx, in ascending order."""
        table = aggregate(statements)
        if table.columns[1:] != self.names:
            raise ValueError("The statement columns are not in the order the model was trained on")
        X = table.select(pl.col(self.names).cast(pl.Float32)).to_numpy()
        lgbm = self.booster.predict(X)
        gru = self._gru(statements)
        probabilities = {"lightgbm": self.ensemble.lgbm_probability(lgbm), "gru": gru,
                         "ensemble": self.ensemble.probability(lgbm, gru)}
        contributions = sum_by(shap_values(self.booster, X)[0], [group_name(n) for n in self.names])
        return [{
            sc.IDX: int(idx),
            "scores": {name: {"probability": float(p[i]), "risk_level": risk_level(p[i]), "calibrated": name != "gru"}
                       for name, p in probabilities.items()},
            "reasons": _reasons({group: float(v[i]) for group, v in contributions.items()}),
        } for i, idx in enumerate(table[sc.IDX])]

    def _gru(self, statements: pl.DataFrame) -> np.ndarray:
        x, c, length, _ = transform(statements, self.preprocess)
        inputs = {"x": x.astype(np.float32), "c": c.astype(np.int64), "length": length.astype(np.int64)}
        logits = [session.run(None, inputs)[0].astype(np.float64) for session in self.sessions]
        return np.mean([1 / (1 + np.exp(-z)) for z in logits], axis=0)


def _category(name: str, value) -> int | None:
    """The code used in the converted data. Text categories are stored as their position in a fixed list."""
    if value is None or value == "":
        return None
    if name in sc.TEXT_CATEGORIES:
        if str(value) not in sc.TEXT_CATEGORIES[name]:
            raise ValueError(f"Unknown category {value!r} in {name}")
        return sc.TEXT_CATEGORIES[name].index(str(value))
    if float(value) != int(float(value)):
        raise ValueError(f"{name} needs a whole number, got {value!r}")
    return int(float(value))


def _reasons(contributions: dict[str, float]) -> list[dict]:
    """How much each feature group moved LightGBM's score (SHAP, log-odds), strongest first."""
    ordered = sorted(contributions.items(), key=lambda item: -abs(item[1]))
    return [{"group": group, "direction": "raises" if value > 0 else "lowers", "contribution": value}
            for group, value in ordered if value != 0]
