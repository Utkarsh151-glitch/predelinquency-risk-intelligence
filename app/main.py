import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

# Ensure the project root is on sys.path, so the ml package can be imported wherever the server is started from.
_PROJECT_ROOT = str(Path(__file__).resolve().parents[1])
if _PROJECT_ROOT not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT)

from fastapi import Depends, FastAPI, HTTPException, Query, Request  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from pymongo.errors import PyMongoError  # noqa: E402
from starlette.responses import JSONResponse  # noqa: E402

from app.config import ALLOWED_ORIGINS, DEFAULT_MODEL, MODELS, MONGODB_URI  # noqa: E402
from app.customer_store import CustomerStore, connect  # noqa: E402
from app.model_metrics_engine import get_model_metrics  # noqa: E402
from app.models import ScoreRequest  # noqa: E402
from app.scoring import Scorer  # noqa: E402

log = logging.getLogger("uvicorn.error")
ModelName = Literal[MODELS]
NOTE = "Probabilities are relative to the subsampled Kaggle dataset, not real default rates."


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Load the models and open the database once. Without them, only the endpoints that need them are unavailable."""
    app.state.scorer = app.state.store = None
    try:
        app.state.scorer = Scorer()
    except FileNotFoundError as error:
        log.warning("Scoring is off. %s", error)
    try:
        app.state.store = CustomerStore(connect(MONGODB_URI)) if MONGODB_URI else None
    except ValueError as error:
        log.warning("Customer pages are off. %s", error)
    yield


app = FastAPI(title="Pre-Delinquency Risk Intelligence API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_credentials=False, allow_methods=["*"],
                   allow_headers=["*"])


def scorer(request: Request) -> Scorer:
    if request.app.state.scorer is None:
        raise HTTPException(503, "The model files are not on this computer. See docs/MODEL_CARD.md.")
    return request.app.state.scorer


def store(request: Request) -> CustomerStore:
    if request.app.state.store is None:
        raise HTTPException(503, "Customer pages need a MongoDB on this computer. Set MONGODB_URI.")
    return request.app.state.store


@app.exception_handler(PyMongoError)
def database_error(request: Request, error: PyMongoError) -> JSONResponse:
    log.error("MongoDB: %s", error)
    return JSONResponse({"detail": "The customer database did not answer. Is MongoDB running?"}, status_code=503)


@app.get("/")
def root():
    return {"message": "Pre-Delinquency Risk Engine is running"}


@app.get("/model-metrics")
def model_metrics():
    """The recorded results of the single test run."""
    return get_model_metrics()


@app.post("/predict")
def predict(body: ScoreRequest, engine: Scorer = Depends(scorer)):
    """Score one customer from up to 13 monthly statements."""
    try:
        result = engine.score(engine.statements(body.statements))[0]
    except (ValueError, TypeError) as error:
        raise HTTPException(422, str(error)) from error
    return {"customer_id": body.customer_id, "default_model": DEFAULT_MODEL, "scores": result["scores"],
            "reasons": result["reasons"], "note": NOTE}


@app.get("/portfolio-summary")
def portfolio_summary(model: ModelName = DEFAULT_MODEL, customers: CustomerStore = Depends(store)):
    return customers.summary(model)


@app.get("/customers")
def get_customers(
    model: ModelName = DEFAULT_MODEL,
    risk_level: Literal["HIGH", "MEDIUM", "LOW"] | None = None,
    min_probability: float = Query(0, ge=0, le=1),
    max_probability: float = Query(1, ge=0, le=1),
    customer_id: str = Query("", max_length=64, description="The start of a customer ID"),
    sort: Literal["probability", "customer_id", "n_statements"] = "probability",
    descending: bool = True,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    customers: CustomerStore = Depends(store),
):
    """One page of scored customers. The counts describe everyone who matches the filters, not only this page."""
    return customers.search(model, risk_level, min_probability, max_probability, customer_id, sort, descending, limit,
                            offset)


@app.get("/alerts")
def get_alerts(model: ModelName = DEFAULT_MODEL, customers: CustomerStore = Depends(store)):
    return customers.search(model, risk_level="HIGH", limit=100)["customers"]


@app.get("/customers/{customer_id}/explain")
def get_customer_explain(customer_id: str, customers: CustomerStore = Depends(store)):
    customer = get_customer(customer_id, customers)
    return {"customer_id": customer_id, "explains": "lightgbm", "reasons": customer["reasons"]}


@app.get("/customers/{customer_id}")
def get_customer(customer_id: str, customers: CustomerStore = Depends(store)):
    customer = customers.get(customer_id)
    if not customer:
        raise HTTPException(404, "Customer not found")
    return customer
