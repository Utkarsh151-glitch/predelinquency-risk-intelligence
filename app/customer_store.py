"""Scored customers in a MongoDB on this computer. Used in local mode only.

The competition rules don't allow giving customer data to others, so a database on another machine is refused.
"""
from pymongo import MongoClient
from pymongo.collection import Collection
from pymongo.uri_parser import parse_uri

from app.config import MODELS, MONGODB_DB_NAME

COLLECTION = "amex_customers"
LOCAL_HOSTS = ("localhost", "127.0.0.1", "::1")


def connect(uri: str) -> Collection:
    if uri.startswith("mongodb+srv://"):
        raise ValueError("Customer data must stay on this computer, so a hosted MongoDB is not allowed")
    if any(host not in LOCAL_HOSTS for host, _ in parse_uri(uri)["nodelist"]):
        raise ValueError("Customer data must stay on this computer, so MongoDB has to run on localhost")
    client = MongoClient(uri, serverSelectionTimeoutMS=3000)
    return client[MONGODB_DB_NAME][COLLECTION]


def create_indexes(collection: Collection) -> None:
    collection.create_index("customer_id", unique=True)
    for model in MODELS:
        collection.create_index([(f"scores.{model}.probability", -1), ("customer_id", 1)])


class CustomerStore:
    def __init__(self, collection: Collection) -> None:
        self.collection = collection

    def search(self, model: str, risk_level: str | None = None, min_probability: float = 0, max_probability: float = 1,
               customer_id: str = "", sort: str = "probability", descending: bool = True, limit: int = 50,
               offset: int = 0) -> dict:
        """One page of customers, with the counts of everyone who matches the filters."""
        score = f"scores.{model}"
        query: dict = {f"{score}.probability": {"$gte": min_probability, "$lte": max_probability}}
        if risk_level:
            query[f"{score}.risk_level"] = risk_level
        if customer_id:  # IDs that start with the text; a range uses the index and needs no escaping
            query["customer_id"] = {"$gte": customer_id, "$lt": customer_id + "\uffff"}
        field = f"{score}.probability" if sort == "probability" else sort
        order = [(field, -1 if descending else 1)] + ([] if sort == "customer_id" else [("customer_id", 1)])
        page = self.collection.find(query, {"_id": 0, "history": 0}).sort(order).skip(offset).limit(limit)
        return {**self._count(query, model), "limit": limit, "offset": offset, "customers": list(page)}

    def summary(self, model: str) -> dict:
        return self._count({}, model)

    def get(self, customer_id: str) -> dict | None:
        return self.collection.find_one({"customer_id": customer_id}, {"_id": 0})

    def _count(self, query: dict, model: str) -> dict:
        groups = self.collection.aggregate([{"$match": query},
                                            {"$group": {"_id": f"$scores.{model}.risk_level", "n": {"$sum": 1}}}])
        counts = {group["_id"]: group["n"] for group in groups}
        return {"model": model, "total_customers": sum(counts.values()), "high_risk": counts.get("HIGH", 0),
                "medium_risk": counts.get("MEDIUM", 0), "low_risk": counts.get("LOW", 0)}
