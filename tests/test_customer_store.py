import mongomock
import pytest

from app import customer_store as cs


def customer(customer_id, probability, level, n_statements=13):
    score = {"probability": probability, "risk_level": level, "calibrated": True}
    return {"customer_id": customer_id, "n_statements": n_statements, "history": {"dates": []}, "reasons": [],
            "scores": {"lightgbm": score, "gru": {**score, "probability": 0.5, "risk_level": "MEDIUM"}}}


@pytest.fixture
def store():
    collection = mongomock.MongoClient().db.customers
    collection.insert_many([customer("aa1", 0.95, "HIGH"), customer("ab2", 0.70, "HIGH", 2),
                            customer("b.3", 0.45, "MEDIUM"), customer("b14", 0.10, "LOW"),
                            customer("c55", 0.10, "LOW", 5)])
    return cs.CustomerStore(collection)


def ids(page):
    return [c["customer_id"] for c in page["customers"]]


def test_pages_cover_every_customer_once_even_with_equal_scores(store):
    pages = [store.search("lightgbm", limit=2, offset=offset) for offset in (0, 2, 4)]
    assert sum(map(ids, pages), []) == ["aa1", "ab2", "b.3", "b14", "c55"]
    assert all(p["total_customers"] == 5 for p in pages)
    assert "history" not in pages[0]["customers"][0] and "_id" not in pages[0]["customers"][0]


def test_counts_describe_the_filtered_customers(store):
    page = store.search("lightgbm", min_probability=0.4, limit=1)
    assert (page["total_customers"], page["high_risk"], page["medium_risk"], page["low_risk"]) == (3, 2, 1, 0)
    assert ids(store.search("lightgbm", risk_level="LOW")) == ["b14", "c55"]


def test_search_treats_the_text_literally(store):
    assert ids(store.search("lightgbm", customer_id="a")) == ["aa1", "ab2"]
    assert ids(store.search("lightgbm", customer_id="b.")) == ["b.3"]  # not a pattern


def test_sorting_and_choice_of_model(store):
    assert ids(store.search("lightgbm", sort="n_statements", descending=False))[:2] == ["ab2", "c55"]
    assert store.summary("gru")["medium_risk"] == 5
    assert store.summary("lightgbm")["high_risk"] == 2


def test_get_returns_the_history_or_nothing(store):
    assert store.get("aa1")["history"] == {"dates": []}
    assert store.get("zz") is None


@pytest.mark.parametrize("uri", ["mongodb+srv://cluster.example.net/", "mongodb://db.example.net:27017",
                                 "mongodb://localhost:27017,db.example.net:27017"])
def test_a_database_on_another_machine_is_refused(uri):
    with pytest.raises(ValueError, match="stay on this computer"):
        cs.connect(uri)


def test_a_local_database_is_accepted():
    assert cs.connect("mongodb://127.0.0.1:27017").name == cs.COLLECTION
