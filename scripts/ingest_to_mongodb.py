"""Score a random sample of test customers and store them in a MongoDB on this computer, for the local customer pages.

Run from the repo root, with MongoDB running on this computer:
  python scripts/ingest_to_mongodb.py
  python scripts/ingest_to_mongodb.py --customers 1000

A database on another machine is refused, because the competition rules don't allow giving the data to others. Running it
again replaces the stored sample.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import polars as pl

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.config import MONGODB_URI  # noqa: E402
from app.customer_store import connect, create_indexes  # noqa: E402
from app.scoring import Scorer  # noqa: E402
from ml.amex import schema as sc  # noqa: E402
from ml.amex.splits import load_splits  # noqa: E402

LOCAL_URI = "mongodb://127.0.0.1:27017"
SHAP_REPORT = ROOT / "models" / "lgbm" / "shap_report.json"
SEED = 42
FEATURES_PER_GROUP = 3


def history_features(shap_report: dict, per_group: int = FEATURES_PER_GROUP) -> dict[str, str]:
    """The numeric features that matter most to LightGBM in each group, for the statement history charts."""
    chosen: dict[str, str] = {}
    for row in shap_report["statement_features"]:  # strongest first
        name, group = row["name"], sc.FEATURE_GROUPS.get(row["name"][:1])
        if group and "_" in name[:2] and name not in sc.CATEGORICAL and list(chosen.values()).count(group) < per_group:
            chosen[name] = group
    return chosen


def documents(statements: pl.DataFrame, ids: dict[int, str], scorer: Scorer, features: dict[str, str]) -> list[dict]:
    histories = {idx: rows for (idx,), rows in statements.sort(sc.IDX, sc.DATE).group_by(sc.IDX)}
    result = []
    for scored in scorer.score(statements):
        idx = scored.pop(sc.IDX)
        rows = histories[idx]
        result.append({
            "customer_id": ids[idx], "n_statements": rows.height, **scored,
            "history": {"dates": [d.isoformat() for d in rows[sc.DATE]],
                        "features": [{"name": f, "group": group, "values": rows[f].to_list()}
                                     for f, group in features.items()]},
        })
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--customers", type=int, default=5000)
    args = parser.parse_args()
    collection = connect(MONGODB_URI or LOCAL_URI)
    collection.database.command("ping")

    test_ids = sorted(load_splits()["test"])
    sample = np.random.default_rng(SEED).choice(test_ids, min(args.customers, len(test_ids)), replace=False)
    table = pl.read_parquet(sc.CUSTOMERS_PARQUET, columns=[sc.IDX, sc.ID]).filter(pl.col(sc.ID).is_in(sample.tolist()))
    ids = dict(zip(table[sc.IDX].to_list(), table[sc.ID].to_list()))
    scorer, features = Scorer(), history_features(json.loads(SHAP_REPORT.read_text(encoding="utf-8")))

    collection.delete_many({})  # only this script writes to this collection
    create_indexes(collection)
    stored = 0
    for path in sorted(sc.STATEMENTS_DIR.glob("*.parquet")):
        statements = pl.read_parquet(path).join(table.select(sc.IDX), on=sc.IDX, how="semi")
        if statements.height:
            stored += len(collection.insert_many(documents(statements, ids, scorer, features)).inserted_ids)
            print(f"{stored:,} customers stored", flush=True)
    if stored != len(ids):
        raise ValueError(f"Stored {stored:,} customers, expected {len(ids):,}")


if __name__ == "__main__":
    main()
