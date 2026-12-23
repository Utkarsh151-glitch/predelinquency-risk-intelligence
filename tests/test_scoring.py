import pytest

pytest.importorskip("torch")

from app.config import risk_level  # noqa: E402
from app.scoring import Scorer  # noqa: E402
from ml.amex import schema as sc  # noqa: E402
from tests.tiny_models import random_statements, save_tiny_models  # noqa: E402


@pytest.fixture(scope="module")
def files(tmp_path_factory):
    return save_tiny_models(tmp_path_factory.mktemp("models"))


@pytest.fixture(scope="module")
def scorer(files):
    return Scorer(**files)


def as_records(statements):
    """The same statements written as in the Kaggle CSV."""
    return [{c: str(v) if c == sc.DATE else sc.TEXT_CATEGORIES[c][v] if c in sc.TEXT_CATEGORIES else v
             for c, v in row.items() if c != sc.IDX} for row in statements.to_dicts()]


def test_every_model_gives_a_probability_and_its_band(scorer):
    results = scorer.score(random_statements(20, seed=5))
    assert [r[sc.IDX] for r in results] == list(range(20))
    for result in results:
        assert set(result["scores"]) == {"lightgbm", "gru", "ensemble"}
        for score in result["scores"].values():
            assert 0 <= score["probability"] <= 1 and score["risk_level"] == risk_level(score["probability"])
        sizes = [abs(reason["contribution"]) for reason in result["reasons"]]
        assert sizes == sorted(sizes, reverse=True)
        assert all((r["contribution"] > 0) == (r["direction"] == "raises") for r in result["reasons"])


def test_one_customer_from_raw_input_scores_as_in_the_group(scorer):
    statements = random_statements(20, seed=5)
    one = statements.filter(statements[sc.IDX] == 7)
    alone = scorer.score(scorer.statements(as_records(one)))[0]
    group = scorer.score(statements)[7]
    for model, score in alone["scores"].items():
        assert score["probability"] == pytest.approx(group["scores"][model]["probability"], abs=1e-5)
    assert [r["group"] for r in alone["reasons"]] == [r["group"] for r in group["reasons"]]


def test_scores_of_a_fixed_input_do_not_change(scorer):
    record = {sc.DATE: "2018-03-01", "P_2": 0.5, "D_39": None, "D_64": "-1", "B_30": 1}
    first, second = (scorer.score(scorer.statements([record])) for _ in range(2))
    assert first == second


@pytest.mark.parametrize("records, message", [
    ([], "Between 1 and 13"),
    ([{sc.DATE: "2018-03-01"}] * 14, "Between 1 and 13"),
    ([{sc.DATE: "2018-03-01", "salary": 1}], "Unknown features: salary"),
    ([{"P_2": 1.0}], "needs its date"),
    ([{sc.DATE: "2018-03-01", "D_63": "??"}], "Unknown category"),
    ([{sc.DATE: "2018-03-01", "B_30": 1.5}], "whole number"),
])
def test_bad_input_is_refused(scorer, records, message):
    with pytest.raises(ValueError, match=message):
        scorer.statements(records)


def test_missing_model_files_are_named(files, tmp_path):
    with pytest.raises(FileNotFoundError, match="nothing.txt"):
        Scorer(**{**files, "lgbm_file": tmp_path / "nothing.txt"})
