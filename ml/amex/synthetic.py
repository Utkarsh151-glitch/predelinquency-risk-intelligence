"""Generate illustrative customers for the public demo from summaries of the TRAINING split.

Run from the repo root:  python -m ml.amex.synthetic

One Gaussian copula per outcome (defaulted or not) describes the whole history: every feature on each of the 13
statements, whether it is missing, the day of the month and the number of statements. It also covers how steady each
feature is over a customer's months, because real features mostly barely move and sometimes jump. Sampling gives new
histories. No real customer is copied or changed into one. See docs/SYNTHETIC_DEMO.md.
"""
import argparse
import datetime as dt
import json
import time
from pathlib import Path

import numpy as np
import polars as pl
import torch

from ml.amex import schema as sc
from ml.amex.copula import CELLS, Copula, quantiles, ranks
from ml.amex.memory import require_free_memory
from ml.amex.splits import load_splits

OUT_DIR = sc.PROCESSED_DIR / "synthetic"
STATEMENTS_FILE = OUT_DIR / "statements.parquet"
CUSTOMERS = 2_000
SEED = 2024
STEPS = 13
LAST_MONTH = (2018, 3)
DAY = "day_of_month"
FLAG_FROM = 0.002  # a feature that is missing less often than this is never missing
BLOCK = 16  # features read at a time
POOL = 8_000  # rows drawn per outcome before taking the few that are needed, to keep every column's distribution


def main_features(count: int = 8) -> list[str]:
    """The features with the largest SHAP values on test customers. They get the sliders in the public demo."""
    groups = json.loads((sc.ROOT / "frontend" / "public" / "data" / "site.json").read_text())["drivers"]["groups"]
    ranked = sorted((f for g in groups for f in g["top"]), key=lambda f: -f["mean_abs_shap"])
    return [f["name"] for f in ranked[:count]]


def training_customers() -> tuple[list[Path], pl.DataFrame]:
    ids = load_splits()["train"]
    keep = pl.read_parquet(sc.CUSTOMERS_PARQUET, columns=[sc.IDX, sc.ID, sc.TARGET]).filter(pl.col(sc.ID).is_in(ids))
    return sorted(sc.STATEMENTS_DIR.glob("*.parquet")), keep.select(sc.IDX, sc.TARGET).sort(sc.IDX)


def histories(statements: pl.DataFrame, features: list[str]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return (customers x 13 x features, lengths, customer_idx). The latest statement is last; NaN is missing or absent."""
    df = statements.sort(sc.IDX, sc.DATE).with_columns(pl.col(sc.DATE).dt.day().alias(DAY))
    lengths = df.group_by(sc.IDX, maintain_order=True).len()
    n = lengths["len"].to_numpy().astype(np.int64)
    end = np.cumsum(n)
    row = np.repeat(np.arange(len(n)), n)
    step = STEPS - (end[row] - np.arange(len(row)))
    out = np.full((len(n), STEPS, len(features)), np.nan, np.float32)
    out[row, step] = df.select(pl.col(features).cast(pl.Float32)).to_numpy()
    return out, n, lengths[sc.IDX].to_numpy()


class Generator:
    """The copula's columns, in order: each feature in each month, each missing-value flag in each month, the number of
    statements, and the steadiness of each feature and flag (its spread over the customer's months, on the hidden scale).
    """

    def __init__(self, features: list[str], device: str) -> None:
        self.features, self.device = features, device
        self.exact = [f in sc.CATEGORICAL or f == DAY for f in features]
        self.values: list[tuple[int, int]] = []  # (feature, month) of each value column
        self.flags: list[tuple[int, int]] = []
        self.always_missing: set[tuple[int, int]] = set()
        self._grid: list[torch.Tensor] = []
        self._flag_grid: list[torch.Tensor] = []
        self.copula: Copula | None = None

    def fit_columns(self, block: torch.Tensor, lengths: torch.Tensor, first: int) -> None:
        """Measure the quantiles of a few features. block: customers x 13 x features."""
        for j in range(block.shape[2]):
            for t in range(STEPS):
                column = block[lengths >= STEPS - t, t, j]
                cell = (first + j, t)
                grid = quantiles(column, self.exact[first + j])
                if grid is None:
                    self.always_missing.add(cell)
                    continue
                self.values.append(cell)
                self._grid.append(grid)
                if column.isnan().float().mean() >= FLAG_FROM:
                    self.flags.append(cell)
                    self._flag_grid.append(quantiles(column.isnan().float(), True))

    def finish_columns(self, lengths: torch.Tensor) -> None:
        grid = torch.stack([*self._grid, *self._flag_grid, quantiles(lengths.float(), True)])
        exact = [self.exact[f] for f, _ in self.values] + [True] * (len(self.flags) + 1)
        self.levels = Copula(grid.double(), torch.tensor(exact, device=self.device))
        flag = {f: len(self.features) + f for f, _ in self.flags}
        series = [f for f, _ in self.values] + [flag[f] for f, _ in self.flags]
        # The columns that belong to one feature or flag share a number.
        _, self.series = torch.tensor(series, device=self.device).unique(return_inverse=True)
        self._spreads: list[torch.Tensor] = []

    def _spread(self, z: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """Mean and standard deviation of every series over the months that were observed (rows x series)."""
        seen = (~z.isnan()).to(z.dtype)
        total = lambda v: torch.zeros(len(z), int(self.series.max()) + 1, dtype=v.dtype,
                                      device=self.device).index_add_(1, self.series, v)
        count = total(seen)
        mean = total(z.nan_to_num(0.0)) / count
        squares = total((z - mean[:, self.series]).nan_to_num(0.0) ** 2)
        return mean, torch.where(count > 1, (squares / count).sqrt(), torch.nan)

    def measure_steadiness(self, x: torch.Tensor, lengths: torch.Tensor) -> None:
        z = self.levels.to_normal(self._rows(x, lengths))[:, :len(self.series)]
        self._spreads.append(self._spread(z)[1].float().cpu())

    def finish_steadiness(self) -> None:
        spread = torch.cat(self._spreads)
        grids = [quantiles(column.to(self.device), False) for column in spread.T]
        # Rare features have too few customers with two values. Their changes keep the size the copula gives them.
        self.measured = torch.tensor([grid is not None for grid in grids], device=self.device)
        grids = [torch.zeros(CELLS, device=self.device) if grid is None else grid for grid in grids]
        self._spreads = []
        exact = torch.cat([self.levels.exact, torch.zeros(len(grids), dtype=torch.bool, device=self.device)])
        self.copula = Copula(torch.cat([self.levels.grid, torch.stack(grids).double()]), exact)

    def _rows(self, x: torch.Tensor, lengths: torch.Tensor) -> torch.Tensor:
        vf, vt = torch.tensor(self.values, device=self.device).T
        ff, ft = torch.tensor(self.flags, device=self.device).T
        flags = x[:, ft, ff].isnan().double()
        flags[lengths[:, None] < STEPS - ft] = torch.nan  # before the first statement
        return torch.cat([x[:, vt, vf].double(), flags, lengths[:, None].double()], dim=1)

    def add(self, x: torch.Tensor, lengths: torch.Tensor) -> None:
        rows = self._rows(x, lengths)
        spread = self._spread(self.levels.to_normal(rows)[:, :len(self.series)])[1]
        self.copula.add(torch.cat([rows, spread], dim=1))

    def sample(self, count: int, seed: int) -> tuple[np.ndarray, np.ndarray]:
        z = self.copula.sample(max(count, POOL), seed)
        drawn = self.copula.to_values(torch.special.ndtr(z))
        vf, vt = torch.tensor(self.values, device=self.device).T
        ff, ft = torch.tensor(self.flags, device=self.device).T
        months = len(self.series)
        lengths, spread = drawn[:, months], drawn[:, months + 1:]
        z = torch.where(lengths[:, None] >= STEPS - torch.cat([vt, ft]), z[:, :months], torch.nan)
        # Keep each customer's level and the shape of the changes, but give the changes the size that was drawn.
        mean, own = self._spread(z)
        size = torch.where(self.measured, spread / own, 1.0).nan_to_num(1.0, 1.0, 1.0)[:, self.series]
        z = mean[:, self.series] + (z - mean[:, self.series]) * size
        # That changes the distribution of a column a little, so the ranks are mapped back onto the measured quantiles.
        probability = torch.cat([ranks(z)[:count], torch.full((count, drawn.shape[1] - months), 0.5, device=self.device)], 1)
        rows = self.copula.to_values(probability)
        x = torch.full((count, STEPS, len(self.features)), torch.nan, dtype=torch.float64, device=self.device)
        x[:, vt, vf] = rows[:, :len(vf)]
        missing = torch.zeros_like(x, dtype=torch.bool)
        missing[:, ft, ff] = rows[:, len(vf):months] > 0.5
        x[missing] = torch.nan
        return x.float().cpu().numpy(), lengths[:count].round().long().cpu().numpy()


def fit(device: str = "cuda") -> tuple[dict[int, Generator], dict[int, int]]:
    parts, keep = training_customers()
    features = [DAY, *(c for c in pl.read_parquet_schema(parts[0]) if c not in (sc.IDX, sc.DATE))]
    generators = {y: Generator(features, device) for y in (0, 1)}
    y_all = keep[sc.TARGET].to_numpy()
    for start in range(0, len(features), BLOCK):
        require_free_memory()
        names = features[start:start + BLOCK]
        columns = [sc.IDX, sc.DATE, *(n for n in names if n != DAY)]
        block = [histories(pl.read_parquet(p, columns=columns).join(keep, on=sc.IDX, how="semi"), names) for p in parts]
        x, lengths = np.concatenate([b[0] for b in block]), np.concatenate([b[1] for b in block])
        if not np.array_equal(np.concatenate([b[2] for b in block]), keep[sc.IDX].to_numpy()):
            raise ValueError("The statements do not cover exactly the training customers")
        for y, generator in generators.items():
            chosen = y_all == y
            generator.fit_columns(torch.from_numpy(x[chosen]).to(device), torch.from_numpy(lengths[chosen]).to(device), start)
    for y, generator in generators.items():
        generator.finish_columns(torch.from_numpy(lengths[y_all == y]).to(device))

    def batches():
        for path in parts:
            require_free_memory()
            x, lengths, idx = histories(pl.read_parquet(path).join(keep, on=sc.IDX, how="semi"), features)
            target = y_all[np.searchsorted(keep[sc.IDX].to_numpy(), idx)]
            for y, generator in generators.items():
                for batch in np.array_split(np.flatnonzero(target == y), 4):
                    yield generator, torch.from_numpy(x[batch]).to(device), torch.from_numpy(lengths[batch]).to(device)

    for generator, x, lengths in batches():
        generator.measure_steadiness(x, lengths)
    for generator in generators.values():
        generator.finish_steadiness()
    for generator, x, lengths in batches():
        generator.add(x, lengths)
    for generator in generators.values():
        generator.copula.solve()
    return generators, {y: int((y_all == y).sum()) for y in (0, 1)}


def to_statements(x: np.ndarray, lengths: np.ndarray, features: list[str]) -> pl.DataFrame:
    """The table the models use, with one statement in every calendar month up to March 2018."""
    customer, step = np.nonzero(np.arange(STEPS) >= STEPS - lengths[:, None])
    values = x[customer, step]
    year, month = LAST_MONTH
    dates = []
    for t, day in zip(step, values[:, features.index(DAY)]):
        months = year * 12 + month - 1 - (STEPS - 1 - int(t))
        first = dt.date(months // 12, months % 12 + 1, 1)
        following = dt.date((months + 1) // 12, (months + 1) % 12 + 1, 1)
        dates.append(first + dt.timedelta(days=min(int(day), (following - first).days) - 1))
    columns = {sc.IDX: pl.Series(customer, dtype=pl.Int32), sc.DATE: pl.Series(dates, dtype=pl.Date)}
    for j, name in enumerate(features):
        if name != DAY:
            kind = pl.Int8 if name in sc.CATEGORICAL else pl.Float32
            columns[name] = pl.Series(values[:, j]).fill_nan(None).cast(kind)
    return pl.DataFrame(columns)


def generate(generators: dict[int, Generator], sizes: dict[int, int], count: int, seed: int):
    """Mix both outcomes in the proportion of the training split, in random order."""
    defaulted = round(count * sizes[1] / sum(sizes.values()))
    drawn = [generators[y].sample(n, seed + y) for y, n in ((0, count - defaulted), (1, defaulted))]
    order = np.random.default_rng(seed).permutation(count)
    return np.concatenate([d[0] for d in drawn])[order], np.concatenate([d[1] for d in drawn])[order]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--customers", type=int, default=CUSTOMERS)
    parser.add_argument("--seed", type=int, default=SEED)
    args = parser.parse_args()
    require_free_memory()
    started = time.perf_counter()
    generators, sizes = fit()
    torch.cuda.empty_cache()
    print(f"Fitted on {sum(sizes.values()):,} training customers in {time.perf_counter() - started:.0f} s, "
          f"{len(generators[0].copula.grid):,} columns", flush=True)
    x, lengths = generate(generators, sizes, args.customers, args.seed)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    table = to_statements(x, lengths, generators[0].features)
    table.write_parquet(STATEMENTS_FILE)
    print(f"Wrote {args.customers:,} customers with {table.height:,} statements to {STATEMENTS_FILE}")


if __name__ == "__main__":
    main()
