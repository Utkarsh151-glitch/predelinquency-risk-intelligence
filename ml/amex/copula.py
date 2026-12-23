"""A Gaussian copula for columns with repeated values and gaps.

Each column is described by 1,001 quantiles, and all columns together by one correlation matrix of hidden normal
variables. Only these summaries are kept, never a row of the data. NaN means "not observed" and is skipped pair by pair.

Repeated values (categories, zeros, missing-value flags) blur the correlation that can be measured directly. The hidden
correlation is therefore solved for, so that it reproduces the measured one (the NORTA method, with Hermite series).
"""
import math

import numpy as np
import torch

CELLS = 1001
TERMS = 30  # of the Hermite series
MAX_CORRELATION = 0.999
MIN_PAIRS = 500  # with fewer rows that have both values, two columns count as unrelated

_PROBABILITY = (torch.arange(CELLS, dtype=torch.float64) + 0.5) / CELLS
_NORMAL = torch.special.ndtri(_PROBABILITY)


def quantiles(column: torch.Tensor, exact: bool) -> torch.Tensor | None:
    """1,001 quantiles of the observed values, or None with too few of them. exact: never a value between two others."""
    values = column[~column.isnan()].sort().values
    if len(values) < MIN_PAIRS:
        return None
    place = _PROBABILITY.to(values.device) * (len(values) - 1)
    low = place.floor().long()
    if exact:
        return values[place.round().long()]
    share = (place - low).to(values.dtype)
    return values[low] * (1 - share) + values[(low + 1).clamp(max=len(values) - 1)] * share


def _run_means(grid: torch.Tensor) -> torch.Tensor:
    """The hidden normal value of each quantile. Quantiles with the same value share their average."""
    normal = _NORMAL.to(grid.device).expand_as(grid)
    new = torch.ones_like(grid, dtype=torch.bool)
    new[:, 1:] = grid[:, 1:] != grid[:, :-1]
    run = new.cumsum(1) - 1
    total = torch.zeros_like(normal).scatter_add_(1, run, normal)
    count = torch.zeros_like(normal).scatter_add_(1, run, torch.ones_like(normal))
    return (total / count.clamp(min=1)).gather(1, run)


class Copula:
    def __init__(self, grid: torch.Tensor, exact: torch.Tensor) -> None:
        """grid holds one row of quantiles per column. exact marks the columns that only take listed values."""
        self.grid, self.exact = grid.contiguous(), exact
        self.normal = _run_means(self.grid).contiguous()
        columns = len(grid)
        self._sums = [torch.zeros(columns, columns, dtype=torch.float64, device=grid.device) for _ in range(3)]
        self.root: torch.Tensor | None = None

    def to_normal(self, rows: torch.Tensor) -> torch.Tensor:
        """Hidden normal value of every cell. NaN stays NaN."""
        x = rows.T.contiguous()
        low = torch.searchsorted(self.grid, x).clamp(max=CELLS - 1)
        below = (low - 1).clamp(min=0)
        right, left = self.grid.gather(1, low), self.grid.gather(1, below)
        share = ((x - left) / (right - left)).nan_to_num(1.0, 1.0, 1.0).clamp(0, 1)
        z = self.normal.gather(1, below) * (1 - share) + self.normal.gather(1, low) * share
        return torch.where(x.isnan(), torch.nan, z).T

    def add(self, rows: torch.Tensor) -> None:
        """Count a batch of rows. Call this for all data, then solve()."""
        z = self.to_normal(rows)
        seen = (~z.isnan()).float()
        z = z.nan_to_num(0.0).float()
        for total, part in zip(self._sums, (seen.T @ seen, z.T @ seen, z.T @ z)):
            total += part

    def solve(self) -> None:
        pairs, first, product = self._sums
        n = pairs.clamp(min=1)
        covariance = product / n - (first / n) * (first.T / n)
        covariance[pairs < MIN_PAIRS] = 0

        # c[i, k]: how much column i follows the k-th Hermite polynomial of its hidden normal variable.
        z = _NORMAL.to(self.grid.device)
        polynomials = [torch.ones_like(z), z]
        for k in range(1, TERMS):
            polynomials.append((z * polynomials[k] - math.sqrt(k) * polynomials[k - 1]) / math.sqrt(k + 1))
        c = self.normal @ torch.stack(polynomials[1:]).T / CELLS

        hidden = torch.zeros_like(covariance)
        for start in range(0, len(c), 128):
            weights = c[start:start + 128, None, :] * c[None, :, :]
            target = covariance[start:start + 128]
            low, high = torch.full_like(target, -MAX_CORRELATION), torch.full_like(target, MAX_CORRELATION)
            for _ in range(24):
                middle = (low + high) / 2
                value = torch.zeros_like(middle)
                for k in range(TERMS - 1, -1, -1):
                    value = (value + weights[..., k]) * middle
                low, high = torch.where(value < target, middle, low), torch.where(value < target, high, middle)
            hidden[start:start + 128] = (low + high) / 2
        hidden[covariance == 0] = 0
        hidden = (hidden + hidden.T) / 2
        hidden.fill_diagonal_(1)

        # Pairs were measured on different rows, so the matrix has to be moved to the nearest valid one.
        values, vectors = torch.linalg.eigh(hidden)
        root = vectors * values.clamp(min=1e-6).sqrt()
        self.root = (root / root.norm(dim=1, keepdim=True)).float()
        self._sums = []  # several hundred megabytes that are no longer needed

    def sample(self, count: int, seed: int) -> torch.Tensor:
        """Hidden normal values of new rows."""
        random = torch.from_numpy(np.random.default_rng(seed).standard_normal((count, len(self.grid)), np.float32))
        return random.to(self.root) @ self.root.T

    def to_values(self, probability: torch.Tensor) -> torch.Tensor:
        """Turn probabilities (rows x columns) into values, each between two neighbouring quantiles of its column."""
        place = (probability * CELLS - 0.5).clamp(0, CELLS - 1).T
        low = place.nan_to_num(0.0).floor().long().clamp(max=CELLS - 2)
        share = place - low
        share = torch.where(self.exact[:, None], share.round(), share)
        return (self.grid.gather(1, low) * (1 - share) + self.grid.gather(1, low + 1) * share).T


def ranks(z: torch.Tensor) -> torch.Tensor:
    """The rank of each value in its column as a probability. NaN stays NaN and doesn't count."""
    order = z.nan_to_num(torch.inf).argsort(0).argsort(0)
    probability = (order + 0.5) / (~z.isnan()).sum(0).clamp(min=1)
    return torch.where(z.isnan(), torch.nan, probability)
