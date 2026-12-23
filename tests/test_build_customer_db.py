import json

import pytest

pytest.importorskip("torch")

from app.scoring import Scorer  # noqa: E402
from ml.amex import schema as sc  # noqa: E402
from scripts import build_customer_db as build  # noqa: E402
from tests.tiny_models import random_statements, save_tiny_models  # noqa: E402


def test_history_features_are_the_strongest_numeric_ones_of_each_group():
    report = {"statement_features": [{"name": n} for n in ("P_2", "D_39", "n_statements", "D_63", "D_41", "D_44", "B_1")]}
    assert build.history_features(report, per_group=2) == {
        "P_2": "Payment", "D_39": "Delinquency", "D_41": "Delinquency", "B_1": "Balance"}


def test_documents_hold_scores_reasons_and_the_ordered_history(tmp_path):
    statements = random_statements(6, seed=4)
    ids = {i: f"made-up-{i}" for i in range(6)}
    docs = build.documents(statements.reverse(), ids, Scorer(**save_tiny_models(tmp_path)), {"P_2": "Payment"})
    assert [d["customer_id"] for d in docs] == list(ids.values())
    for i, doc in enumerate(docs):
        own = statements.filter(statements[sc.IDX] == i)
        assert doc["n_statements"] == own.height and doc["history"]["dates"] == sorted(doc["history"]["dates"])
        assert doc["history"]["features"][0]["values"] == own["P_2"].to_list()
        assert set(doc["scores"]) == {"lightgbm", "gru", "ensemble"}
    json.dumps(docs)  # plain values only
