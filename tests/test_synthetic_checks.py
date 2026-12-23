"""The privacy check has to notice a customer that was copied."""
import numpy as np
import pytest

torch = pytest.importorskip("torch")

from ml.amex.synthetic_checks import nearest  # noqa: E402


def test_privacy_check_finds_a_copied_customer_but_not_the_customer_itself():
    rng = np.random.default_rng(3)

    class Base:
        x = rng.standard_normal((50, 1, 4)).astype(np.float32)
        c = rng.integers(1, 5, (50, 1, 2)).astype(np.int8)

    everyone, last = np.arange(50), slice(0, 1)
    copy = nearest((Base.x[[7]], Base.c[[7]]), None, Base, everyone, last, "cpu")
    assert copy[0] == pytest.approx(0, abs=1e-3)
    own = nearest((Base.x, Base.c), everyone, Base, everyone, last, "cpu")
    assert own.min() > 0.05
    # by hand: the root mean square over 4 values and 2 categories, where a different category counts as 1
    gaps = ((Base.x[7] - Base.x) ** 2).sum((1, 2)) + (Base.c[7] != Base.c).sum((1, 2))
    assert own[7] == pytest.approx(np.sqrt(np.delete(gaps, 7).min() / 6), abs=1e-3)
