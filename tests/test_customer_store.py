import subprocess
from pathlib import Path

import pytest

from app import customer_store as cs
from app.config import CUSTOMER_DB


def customer(customer_id, probability, level, n_statements=13):
    score = {"probability": probability, "risk_level": level, "calibrated": True}
    return {"customer_id": customer_id, "n_statements": n_statements, "history": {"dates": []}, "reasons": [],
            "scores": {"lightgbm": score, "ensemble": score,
                       "gru": {**score, "probability": 0.5, "risk_level": "MEDIUM"}}}


CUSTOMERS = [customer("aa1", 0.95, "HIGH"), customer("ab2", 0.70, "HIGH", 2), customer("b%3", 0.45, "MEDIUM"),
             customer("b14", 0.10, "LOW"), customer("c55", 0.10, "LOW", 5)]


@pytest.fixture
def store(tmp_path, monkeypatch):
    monkeypatch.setattr(cs, "ROOT", tmp_path)
    assert cs.write("data/customers.db", CUSTOMERS) == 5
    return cs.CustomerStore("data/customers.db")


def ids(page):
    return [c["customer_id"] for c in page["customers"]]


def test_pages_cover_every_customer_once_even_with_equal_scores(store):
    pages = [store.search("lightgbm", limit=2, offset=offset) for offset in (0, 2, 4)]
    assert sum(map(ids, pages), []) == ["aa1", "ab2", "b%3", "b14", "c55"]
    assert all(p["total_customers"] == 5 for p in pages)
    assert "history" not in pages[0]["customers"][0] and "_id" not in pages[0]["customers"][0]


def test_counts_describe_the_filtered_customers(store):
    page = store.search("lightgbm", min_probability=0.4, limit=1)
    assert (page["total_customers"], page["high_risk"], page["medium_risk"], page["low_risk"]) == (3, 2, 1, 0)
    assert ids(store.search("lightgbm", risk_level="LOW")) == ["b14", "c55"]


def test_search_treats_the_text_literally(store):
    assert ids(store.search("lightgbm", customer_id="a")) == ["aa1", "ab2"]
    assert ids(store.search("lightgbm", customer_id="b%")) == ["b%3"]  # not a pattern


def test_sorting_and_choice_of_model(store):
    assert ids(store.search("lightgbm", sort="n_statements", descending=False))[:2] == ["ab2", "c55"]
    assert store.summary("gru")["medium_risk"] == 5
    assert store.summary("lightgbm")["high_risk"] == 2


def test_get_returns_the_history_or_nothing(store):
    assert store.get("aa1")["history"] == {"dates": []}
    assert store.get("zz") is None


def test_unknown_fields_never_reach_the_sql(store):
    with pytest.raises(ValueError):
        store.search("lightgbm", sort="1; DROP TABLE customers")
    with pytest.raises(ValueError):
        store.search("x")


def test_writing_again_replaces_the_sample(store):
    assert cs.write("data/customers.db", CUSTOMERS[:2]) == 2
    assert store.summary("lightgbm")["total_customers"] == 2


def test_a_missing_database_says_how_to_build_it(tmp_path, monkeypatch):
    monkeypatch.setattr(cs, "ROOT", tmp_path)
    with pytest.raises(cs.DatabaseMissing, match="build_customer_db.py"):
        cs.CustomerStore("nothing.db").summary("lightgbm")


@pytest.mark.parametrize("path", ["../customers.db", str(Path.home() / "customers.db"), "//server/share/customers.db",
                                  "data/customers.sqlite"])
def test_files_outside_the_project_or_not_ignored_by_git_are_refused(path):
    with pytest.raises(ValueError, match="inside"):
        cs.CustomerStore(path)


def test_the_default_database_is_ignored_by_git():
    path = cs.local_path(CUSTOMER_DB)
    assert subprocess.run(["git", "check-ignore", "-q", str(path)], cwd=cs.ROOT).returncode == 0
