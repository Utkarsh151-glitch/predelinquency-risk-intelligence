"""Paths, column names and types shared by the AmEx pipeline."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / "data" / "raw"
PROCESSED_DIR = ROOT / "data" / "processed"
SPLITS_DIR = ROOT / "data" / "splits"

TRAIN_CSV = RAW_DIR / "train_data.csv"
LABELS_CSV = RAW_DIR / "train_labels.csv"
STATEMENTS_DIR = PROCESSED_DIR / "statements"
CUSTOMERS_PARQUET = PROCESSED_DIR / "customers.parquet"

ID = "customer_ID"
IDX = "customer_idx"
DATE = "S_2"
TARGET = "target"

# Categorical features as listed on the competition's data page.
CATEGORICAL = ("B_30", "B_38", "D_114", "D_116", "D_117", "D_120", "D_126", "D_63", "D_64", "D_66", "D_68")

# The two text categoricals are stored as the position in these lists. Conversion stops on any other value.
# "-1" is a real category of D_64 and is different from a missing value.
TEXT_CATEGORIES = {
    "D_63": ("CL", "CO", "CR", "XL", "XM", "XZ"),
    "D_64": ("-1", "O", "R", "U"),
}

FEATURE_GROUPS = {"D": "Delinquency", "S": "Spend", "P": "Payment", "B": "Balance", "R": "Risk"}


def numeric_features(columns) -> list[str]:
    skip = {ID, IDX, DATE, TARGET, *CATEGORICAL}
    return [c for c in columns if c not in skip]
