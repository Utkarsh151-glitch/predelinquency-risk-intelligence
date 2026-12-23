import mongomock
import pytest
from fastapi.testclient import TestClient
from pymongo.errors import ServerSelectionTimeoutError

pytest.importorskip("torch")

from app import main  # noqa: E402
from app.customer_store import CustomerStore  # noqa: E402
from app.scoring import Scorer  # noqa: E402
from tests.test_customer_store import customer  # noqa: E402
from tests.tiny_models import save_tiny_models  # noqa: E402

BODY = {"customer_id": "made-up", "statements": [{"S_2": "2018-02-01", "P_2": 0.4, "D_64": "O"},
                                                 {"S_2": "2018-03-01", "P_2": None, "D_64": "-1"}]}


@pytest.fixture(scope="module")
def tiny_scorer(tmp_path_factory):
    return Scorer(**save_tiny_models(tmp_path_factory.mktemp("models")))


@pytest.fixture
def client(monkeypatch):
    """The API as in a fresh clone: no model files and no database."""
    def missing():
        raise FileNotFoundError("no models")
    monkeypatch.setattr(main, "Scorer", missing)
    monkeypatch.setattr(main, "MONGODB_URI", "")
    with TestClient(main.app) as client:
        yield client


@pytest.fixture
def full_client(client, tiny_scorer):
    collection = mongomock.MongoClient().db.customers
    collection.insert_many([customer("aa1", 0.95, "HIGH"), customer("b14", 0.10, "LOW")])
    client.app.state.scorer, client.app.state.store = tiny_scorer, CustomerStore(collection)
    return client


def test_a_fresh_clone_serves_metrics_and_says_what_is_missing(client):
    assert client.get("/").status_code == 200
    assert client.get("/model-metrics").json()["split"] == "test"
    assert client.get("/customers").status_code == client.post("/predict", json=BODY).status_code == 503
    assert "MONGODB_URI" in client.get("/portfolio-summary").json()["detail"]


def test_predict_scores_with_all_models(full_client):
    result = full_client.post("/predict", json=BODY).json()
    assert set(result["scores"]) == {"lightgbm", "gru", "ensemble"} and result["default_model"] == "lightgbm"
    assert result["reasons"] and "not real default rates" in result["note"]


@pytest.mark.parametrize("statement", [{"P_2": 1}, {"S_2": "yesterday"}, {"S_2": "2018-03-01", "salary": 5},
                                       {"S_2": "2018-03-01", "P_2": "high"}])
def test_predict_refuses_bad_statements(full_client, statement):
    assert full_client.post("/predict", json={"customer_id": "x", "statements": [statement]}).status_code == 422


def test_customers_summary_detail_and_reasons(full_client):
    page = full_client.get("/customers", params={"risk_level": "HIGH"}).json()
    assert page["total_customers"] == 1 and page["customers"][0]["customer_id"] == "aa1"
    summary = full_client.get("/portfolio-summary").json()
    assert (summary["total_customers"], summary["high_risk"], summary["low_risk"]) == (2, 1, 1)
    assert full_client.get("/customers/b14").json()["n_statements"] == 13
    assert full_client.get("/customers/b14/explain").json()["explains"] == "lightgbm"
    assert [c["customer_id"] for c in full_client.get("/alerts").json()] == ["aa1"]
    assert full_client.get("/customers/unknown").status_code == 404
    assert full_client.get("/customers", params={"sort": "random"}).status_code == 422


def test_only_configured_origins_are_allowed(client):
    allowed = client.get("/", headers={"Origin": "http://localhost:5173"}).headers
    assert allowed["access-control-allow-origin"] == "http://localhost:5173"
    assert "access-control-allow-origin" not in client.get("/", headers={"Origin": "http://evil.example"}).headers


def test_a_stopped_database_gives_a_clear_error(full_client):
    class Stopped:
        def __getattr__(self, name):
            raise ServerSelectionTimeoutError("no server")
    full_client.app.state.store = CustomerStore(Stopped())
    response = full_client.get("/customers")
    assert response.status_code == 503 and "MongoDB" in response.json()["detail"]
