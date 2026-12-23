import os


def _csv_env(name: str, default: str) -> list[str]:
    return [item.strip() for item in os.getenv(name, default).split(",") if item.strip()]


# Scored customers for the local pages. Relative to the project folder.
CUSTOMER_DB = os.getenv("CUSTOMER_DB", "data/processed/customers.db")

ALLOWED_ORIGINS = _csv_env(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)

# LightGBM is the default: on the test split the ensemble only ties with it on the main metric.
MODELS = ("lightgbm", "gru", "ensemble")
DEFAULT_MODEL = "lightgbm"

# Risk bands, as calibrated probabilities. A customer exactly on a cut-off belongs to the higher band.
HIGH_RISK = 0.70
MEDIUM_RISK = 0.40


def risk_level(probability: float) -> str:
    if probability >= HIGH_RISK:
        return "HIGH"
    return "MEDIUM" if probability >= MEDIUM_RISK else "LOW"
