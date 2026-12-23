"""The Gaussian copula behind the illustrative customers."""
import numpy as np
import pytest

torch = pytest.importorskip("torch")

from ml.amex.copula import CELLS, Copula, quantiles, ranks  # noqa: E402


def _fit(rows: torch.Tensor, exact: list[bool]) -> Copula:
    grid = torch.stack([quantiles(column, e) for column, e in zip(rows.T, exact)])
    copula = Copula(grid, torch.tensor(exact))
    copula.add(rows)
    copula.solve()
    return copula


def test_copula_recovers_the_hidden_correlation_behind_repeated_values():
    rng = np.random.default_rng(0)
    a = rng.standard_normal(40_000)
    b = 0.8 * a + 0.6 * rng.standard_normal(40_000)
    rows = torch.from_numpy(np.column_stack([np.exp(a), b > 0.5, np.digitize(b, [-1, 0, 1.5])])).double()
    copula = _fit(rows, [False, True, True])
    hidden = copula.root @ copula.root.T
    assert hidden[0, 1].item() == pytest.approx(0.8, abs=0.03)
    assert hidden[0, 2].item() == pytest.approx(0.8, abs=0.03)
    assert hidden[1, 2].item() > 0.95  # two readings of the same variable

    z = copula.sample(20_000, seed=1)
    values = copula.to_values(ranks(z))
    assert set(values[:, 1].unique().tolist()) == {0.0, 1.0}
    assert set(values[:, 2].unique().tolist()) == {0.0, 1.0, 2.0, 3.0}
    assert values[:, 1].mean().item() == pytest.approx(rows[:, 1].mean().item(), abs=0.01)
    assert values[:, 0].median().item() == pytest.approx(1.0, abs=0.05)


def test_copula_never_goes_outside_the_quantiles_and_ignores_missing_values():
    rng = np.random.default_rng(1)
    rows = torch.from_numpy(rng.standard_normal((5_000, 2))).double()
    rows[::3, 0] = torch.nan
    copula = _fit(rows, [False, False])
    values = copula.to_values(torch.special.ndtr(copula.sample(5_000, seed=2)))
    assert not values.isnan().any()
    assert (values >= copula.grid[:, 0] - 1e-6).all() and (values <= copula.grid[:, -1] + 1e-6).all()


def test_quantiles_need_enough_values_and_exact_ones_exist():
    assert quantiles(torch.tensor([1.0, 2.0, torch.nan]), True) is None
    grid = quantiles(torch.tensor([0.0, 5.0]).repeat(1_000), True)
    assert len(grid) == CELLS and set(grid.tolist()) == {0.0, 5.0}
