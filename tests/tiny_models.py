"""Tiny models with the real layout, trained on random numbers, so the API can be tested without the dataset."""
import datetime as dt
import json

import lightgbm as lgb
import numpy as np
import polars as pl
import torch

from ml.amex import export_gru as eg
from ml.amex import schema as sc
from ml.amex import sequences as sq
from ml.amex.ensemble import Ensemble
from ml.amex.features import aggregate, feature_columns
from ml.amex.gru import StatementGRU

NUMERIC = ["P_2", "D_39", "B_1"]


def random_statements(customers: int = 300, seed: int = 0) -> pl.DataFrame:
    rng = np.random.default_rng(seed)
    rows = []
    for i in range(customers):
        for month in range(rng.integers(1, 14)):
            rows.append({sc.IDX: i, sc.DATE: dt.date(2017, 3, 1) + dt.timedelta(days=30 * month),
                         **{c: float(rng.normal() + (i % 3 == 0)) for c in NUMERIC},
                         **{c: int(rng.integers(0, 3)) for c in sc.CATEGORICAL}})
    return pl.DataFrame(rows, schema={sc.IDX: pl.Int32, sc.DATE: pl.Date, **dict.fromkeys(NUMERIC, pl.Float32),
                                      **dict.fromkeys(sc.CATEGORICAL, pl.Int8)})


def save_tiny_models(folder) -> dict:
    """Write one LightGBM file, two GRU files, the ensemble and the preprocessing. Returns the Scorer arguments."""
    statements = random_statements()
    table = aggregate(statements)
    names, categorical = feature_columns(statements.columns)
    X = table.select(pl.col(names).cast(pl.Float32)).to_numpy()
    y = (np.arange(len(X)) % 3 == 0).astype(int)
    booster = lgb.train({"objective": "binary", "num_leaves": 4, "min_data_in_leaf": 5, "verbosity": -1, "seed": 0},
                        lgb.Dataset(X, y, feature_name=names, categorical_feature=categorical), 20)
    booster.save_model(folder / "model.txt")

    prep = {"numeric": NUMERIC, "flags": ["P_2"], "time": [sq.GAP, sq.POSITION], "categorical": list(sc.CATEGORICAL),
            "scale": {c: [0.0, 1.0] for c in NUMERIC} | {sq.GAP: [30.0, 10.0], sq.POSITION: [7.0, 4.0]}, "clip_sd": 5.0}
    (folder / "preprocess.json").write_text(json.dumps(prep))
    files = []
    for seed in (0, 1):
        torch.manual_seed(seed)
        files.append(folder / f"gru-{seed}.onnx")
        eg.export(StatementGRU(sq.n_channels(prep), len(sc.CATEGORICAL), hidden=8).eval(), sq.n_channels(prep),
                  len(sc.CATEGORICAL), files[-1])
    Ensemble.fit(y, booster.predict(X), np.random.default_rng(1).random(len(y))).save(folder / "ensemble.npz")
    return {"lgbm_file": folder / "model.txt", "gru_files": tuple(files), "ensemble_file": folder / "ensemble.npz",
            "preprocess_file": folder / "preprocess.json"}
