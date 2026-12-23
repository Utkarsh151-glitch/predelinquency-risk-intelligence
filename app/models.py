from pydantic import BaseModel, Field


class ScoreRequest(BaseModel):
    customer_id: str = Field(max_length=64)
    # Column names and values as in the Kaggle CSV, with the statement date in S_2. The scorer checks them.
    statements: list[dict[str, float | str | None]] = Field(min_length=1, max_length=13)
