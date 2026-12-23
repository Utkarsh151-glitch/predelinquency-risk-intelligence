"""Scored customers in one SQLite file on this computer. Used in local mode only.

The competition rules don't allow giving customer data to others. The file therefore has to be inside the project folder
and end in .db, which .gitignore covers.
"""
import json
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Iterable

from app.config import MODELS

ROOT = Path(__file__).resolve().parents[1]
SORT_FIELDS = ("probability", "customer_id", "n_statements")
COLUMNS = ["customer_id TEXT PRIMARY KEY", "n_statements INTEGER NOT NULL",
           *(f"{m}_probability REAL NOT NULL" for m in MODELS), *(f"{m}_risk_level TEXT NOT NULL" for m in MODELS),
           "scores TEXT NOT NULL", "reasons TEXT NOT NULL", "history TEXT NOT NULL"]


class DatabaseMissing(Exception):
    pass


def local_path(path: str | Path) -> Path:
    """The full path of the database file. Refuses anything that could leave this computer or end up in git."""
    try:
        resolved = (ROOT / path).resolve()
    except OSError:  # an unreachable network share
        resolved = Path(path)
    if not resolved.is_relative_to(ROOT) or resolved.suffix != ".db":
        raise ValueError(f"The customer database must be a .db file inside {ROOT}, not {resolved}")
    return resolved


def write(path: str | Path, customers: Iterable[dict]) -> int:
    """Replace the database with these customers. An interrupted run leaves the old file in place."""
    target = local_path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".tmp.db")
    tmp.unlink(missing_ok=True)
    with closing(sqlite3.connect(tmp)) as db:
        db.execute(f"CREATE TABLE customers ({', '.join(COLUMNS)})")
        for model in MODELS:  # includes the band, so counting never reads the long history texts
            db.execute(f"CREATE INDEX {model}_order ON customers ({model}_probability DESC, customer_id, "
                       f"{model}_risk_level)")
        db.executemany(f"INSERT INTO customers VALUES ({', '.join('?' * len(COLUMNS))})", map(_row, customers))
        db.commit()
        count = db.execute("SELECT count(*) FROM customers").fetchone()[0]
    tmp.replace(target)
    return count


def _row(customer: dict) -> tuple:
    scores = customer["scores"]
    return (customer["customer_id"], customer["n_statements"], *(scores[m]["probability"] for m in MODELS),
            *(scores[m]["risk_level"] for m in MODELS), *(json.dumps(customer[k]) for k in ("scores", "reasons",
                                                                                          "history")))


class CustomerStore:
    def __init__(self, path: str | Path) -> None:
        self.path = local_path(path)

    def search(self, model: str, risk_level: str | None = None, min_probability: float = 0, max_probability: float = 1,
               customer_id: str = "", sort: str = "probability", descending: bool = True, limit: int = 50,
               offset: int = 0) -> dict:
        """One page of customers, with the counts of everyone who matches the filters."""
        if model not in MODELS or sort not in SORT_FIELDS:  # these two become part of the SQL text
            raise ValueError(f"Unknown model or sort field: {model}, {sort}")
        where, values = f"{model}_probability BETWEEN ? AND ?", [min_probability, max_probability]
        if risk_level:
            where, values = f"{where} AND {model}_risk_level = ?", [*values, risk_level]
        if customer_id:  # IDs that start with the text
            where, values = f"{where} AND substr(customer_id, 1, ?) = ?", [*values, len(customer_id), customer_id]
        field = f"{model}_probability" if sort == "probability" else sort
        order = f"{field} {'DESC' if descending else 'ASC'}, customer_id"
        rows = self._query(f"SELECT customer_id, n_statements, scores, reasons FROM customers WHERE {where} "
                           f"ORDER BY {order} LIMIT ? OFFSET ?", [*values, limit, offset])
        return {**self._count(model, where, values), "limit": limit, "offset": offset,
                "customers": [_customer(row) for row in rows]}

    def summary(self, model: str) -> dict:
        return self._count(model, "1", [])

    def get(self, customer_id: str) -> dict | None:
        rows = self._query("SELECT customer_id, n_statements, scores, reasons, history FROM customers "
                           "WHERE customer_id = ?", [customer_id])
        return _customer(rows[0]) if rows else None

    def _count(self, model: str, where: str, values: list) -> dict:
        counts = dict(map(tuple, self._query(f"SELECT {model}_risk_level, count(*) FROM customers WHERE {where} "
                                             "GROUP BY 1", values)))
        return {"model": model, "total_customers": sum(counts.values()), "high_risk": counts.get("HIGH", 0),
                "medium_risk": counts.get("MEDIUM", 0), "low_risk": counts.get("LOW", 0)}

    def _query(self, sql: str, values: list) -> list[sqlite3.Row]:
        if not self.path.exists():
            raise DatabaseMissing(f"{self.path.name} does not exist. Run: python scripts/build_customer_db.py")
        with closing(sqlite3.connect(f"{self.path.as_uri()}?mode=ro", uri=True)) as db:
            db.row_factory = sqlite3.Row
            return db.execute(sql, values).fetchall()


def _customer(row: sqlite3.Row) -> dict:
    return {k: json.loads(row[k]) if k in ("scores", "reasons", "history") else row[k] for k in row.keys()}
