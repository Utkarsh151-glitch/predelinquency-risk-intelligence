"""Split customers 70/15/15 into train, validation and test, stratified on the target.

Run from the repo root:  python -m ml.amex.splits

Splitting is by customer, so all statements of a customer are in the same split. The ID lists go to data/splits/
(not tracked in git); the same data and seed always give the same lists.
"""
import hashlib
from pathlib import Path

import polars as pl
from sklearn.model_selection import train_test_split

from ml.amex import schema as sc

SEED = 42
NAMES = ("train", "val", "test")
VAL_FRACTION = TEST_FRACTION = 0.15


def make_splits(customers: pl.DataFrame, seed: int = SEED) -> dict[str, list[str]]:
    ordered = customers.select(sc.ID, sc.TARGET).sort(sc.ID)  # do not depend on file order
    ids, y = ordered[sc.ID].to_numpy(), ordered[sc.TARGET].to_numpy()
    rest, test, y_rest, _ = train_test_split(ids, y, test_size=TEST_FRACTION, random_state=seed, stratify=y)
    train, val = train_test_split(rest, test_size=VAL_FRACTION / (1 - TEST_FRACTION), random_state=seed,
                                  stratify=y_rest)
    return {"train": sorted(train), "val": sorted(val), "test": sorted(test)}


def check_splits(splits: dict[str, list[str]], all_ids=None) -> None:
    """Raise if a customer is in two splits, is repeated, or (given all_ids) is missing."""
    seen: dict[str, str] = {}
    for name, ids in splits.items():
        for customer in ids:
            if customer in seen:
                raise ValueError(f"Customer {customer} is in both '{seen[customer]}' and '{name}'")
            seen[customer] = name
    if all_ids is not None and set(all_ids) != seen.keys():
        raise ValueError("The splits do not cover exactly the customers in the data")


def save_splits(splits: dict[str, list[str]], folder: Path = sc.SPLITS_DIR) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name, ids in splits.items():
        (folder / f"{name}.txt").write_text("\n".join(ids) + "\n", encoding="ascii", newline="\n")


def load_splits(folder: Path = sc.SPLITS_DIR) -> dict[str, list[str]]:
    return {name: (folder / f"{name}.txt").read_text(encoding="ascii").split() for name in NAMES}


def fingerprint(ids: list[str]) -> str:
    """Short hash to confirm that a rebuilt split is identical, without publishing the IDs."""
    return hashlib.sha256("\n".join(ids).encode()).hexdigest()[:16]


def main() -> None:
    customers = pl.read_parquet(sc.CUSTOMERS_PARQUET)
    splits = make_splits(customers)
    check_splits(splits, customers[sc.ID].to_list())
    save_splits(splits)
    for name, ids in splits.items():
        part = customers.filter(pl.col(sc.ID).is_in(ids))
        print(f"{name:5s} | {len(ids):>7,} customers | {part['n_statements'].sum():>9,} statements | "
              f"default rate {part[sc.TARGET].mean():.4%} | sha256 {fingerprint(ids)}")


if __name__ == "__main__":
    main()
