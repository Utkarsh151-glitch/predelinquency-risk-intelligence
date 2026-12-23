import polars as pl
import pytest

from ml.amex import schema as sc
from ml.amex.splits import NAMES, check_splits, load_splits, make_splits, save_splits


@pytest.fixture
def customers():
    n = 2000
    return pl.DataFrame({sc.ID: [f"{i:064x}" for i in range(n)], sc.TARGET: [int(i % 4 == 0) for i in range(n)]})


def test_no_customer_in_two_splits(customers):
    splits = make_splits(customers)
    check_splits(splits, customers[sc.ID].to_list())
    sets = [set(splits[n]) for n in NAMES]
    assert not (sets[0] & sets[1] or sets[0] & sets[2] or sets[1] & sets[2])


def test_overlap_and_missing_customers_are_detected(customers):
    splits = make_splits(customers)
    ids = customers[sc.ID].to_list()
    with pytest.raises(ValueError, match="is in both"):
        check_splits({**splits, "test": [*splits["test"], splits["train"][0]]}, ids)
    with pytest.raises(ValueError, match="cover"):
        check_splits({**splits, "val": splits["val"][1:]}, ids)


def test_sizes_and_stratification(customers):
    splits = make_splits(customers)
    assert [len(splits[n]) for n in NAMES] == [1400, 300, 300]
    target = dict(customers.iter_rows())
    for ids in splits.values():
        assert sum(target[i] for i in ids) / len(ids) == pytest.approx(0.25, abs=0.005)


def test_splits_do_not_depend_on_row_order(customers):
    assert make_splits(customers) == make_splits(customers.sample(fraction=1.0, shuffle=True, seed=1))


def test_save_and_load(customers, tmp_path):
    splits = make_splits(customers)
    save_splits(splits, tmp_path)
    assert load_splits(tmp_path) == splits


@pytest.mark.skipif(not (sc.SPLITS_DIR / "train.txt").exists(), reason="needs the AmEx data")
def test_saved_splits_do_not_overlap():
    all_ids = pl.read_parquet(sc.CUSTOMERS_PARQUET, columns=[sc.ID])[sc.ID].to_list()
    check_splits(load_splits(), all_ids)
