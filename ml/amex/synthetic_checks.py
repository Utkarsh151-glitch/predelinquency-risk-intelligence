"""Check the illustrative customers: are they far enough from real people, and do they look like real data?

Run from the repo root:  python -m ml.amex.synthetic_checks

Privacy compares every generated customer with every training customer. Realism compares them with a random sample of
training customers, next to the difference between two such samples, which is the best any generator could do. Writes
aggregates only, to docs/synthetic_checks.json.
"""
import json
import time

import lightgbm as lgb
import numpy as np
import polars as pl
import torch
from scipy.stats import ks_2samp, rankdata
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold

from app.config import risk_level
from app.scoring import Scorer
from ml.amex import schema as sc
from ml.amex import sequences as sq
from ml.amex.features import aggregate, load_matrix
from ml.amex.memory import require_free_memory
from ml.amex.synthetic import STATEMENTS_FILE, STEPS, histories, main_features, training_customers

REPORT = sc.ROOT / "docs" / "synthetic_checks.json"
TEST_PREDICTIONS = sc.ROOT / "models" / "ensemble" / "test_predictions.parquet"
REAL_QUERIES = 10_000  # real customers whose own nearest neighbour is measured
CLOSEST_ALLOWED = 0.01  # quantile of the real distances
SEED = 7
BANDS = ("LOW", "MEDIUM", "HIGH")


def points(x: np.ndarray, c: np.ndarray, device: str) -> torch.Tensor:
    """Scaled features plus categories, so that a different category counts as one standard deviation."""
    one_hot = torch.nn.functional.one_hot(torch.from_numpy(c.astype(np.int64)).to(device), sq.N_CODES)
    values = torch.from_numpy(x.astype(np.float32)).to(device)
    return torch.cat([values, one_hot.flatten(-2).float() * 0.5 ** 0.5], dim=-1).flatten(1)


def nearest(queries, own, base: sq.Sequences, rows: np.ndarray, steps: slice, device="cuda") -> np.ndarray:
    """Root mean square distance to the nearest training customer, leaving out the customer itself (own)."""
    q = points(queries[0], queries[1], device)
    norms = (q ** 2).sum(1)
    best = torch.full((len(q),), torch.inf, device=device)
    for start in range(0, len(rows), 8192):
        chunk = rows[start:start + 8192]
        b = points(base.x[chunk][:, steps], base.c[chunk][:, steps], device)
        squared = norms[:, None] + (b ** 2).sum(1)[None] - 2 * q @ b.T
        if own is not None:
            squared[torch.from_numpy(own[:, None] == chunk[None]).to(device)] = torch.inf
        best = torch.minimum(best, squared.min(1).values)
    features = queries[0].shape[1] * (queries[0].shape[2] + queries[1].shape[2])
    return (best.clamp(min=0) / features).sqrt().cpu().numpy()


def privacy(x, c, lengths) -> dict:
    """Two views: the latest statement, against everyone, and the whole history, against histories as long as it."""
    train = sq.load("train")
    rng = np.random.default_rng(SEED)
    picked = np.sort(rng.choice(len(train.idx), REAL_QUERIES, replace=False))
    everyone = np.arange(len(train.idx))
    last = slice(STEPS - 1, STEPS)
    report = {"training_customers": len(everyone), "real_customers_measured": REAL_QUERIES}
    pairs = {"latest_statement": (nearest((x[:, last], c[:, last]), None, train, everyone, last),
                                  nearest((train.x[picked][:, last], train.c[picked][:, last]), picked, train, everyone, last))}
    ours, real = np.zeros(len(x)), np.zeros(REAL_QUERIES)
    for n in np.unique(lengths):
        steps, same = slice(STEPS - n, STEPS), np.flatnonzero(train.length == n)
        mine, theirs = np.flatnonzero(lengths == n), np.flatnonzero(train.length[picked] == n)
        ours[mine] = nearest((x[mine][:, steps], c[mine][:, steps]), None, train, same, steps)
        real[theirs] = nearest((train.x[picked[theirs]][:, steps], train.c[picked[theirs]][:, steps]), picked[theirs],
                               train, same, steps)
    pairs["whole_history"] = ours, real
    for name, (ours, real) in pairs.items():
        limit = float(np.quantile(real, CLOSEST_ALLOWED))
        report[name] = {"limit": limit, "closer_than_limit": int((ours < limit).sum()), "closest": float(ours.min()),
                        "generated_quantiles": np.quantile(ours, (0.01, 0.5, 0.99)).tolist(),
                        "real_quantiles": np.quantile(real, (0.01, 0.5, 0.99)).tolist()}
    return report


def _rank_correlations(x: np.ndarray) -> np.ndarray:
    ranks = np.column_stack([rankdata(np.nan_to_num(column, nan=np.nanmedian(column))) for column in x.T])
    return np.corrcoef(ranks, rowvar=False)


def _month_to_month(x: np.ndarray) -> np.ndarray:
    """Rank correlation of each feature with itself one statement earlier. x: customers x 13 x features."""
    out = []
    for f in range(x.shape[2]):
        before, after = x[:, :-1, f].ravel(), x[:, 1:, f].ravel()
        both = ~np.isnan(before) & ~np.isnan(after)
        out.append(np.corrcoef(rankdata(before[both]), rankdata(after[both]))[0, 1] if both.sum() > 500 else np.nan)
    return np.array(out)


def compare(a: pl.DataFrame, b: pl.DataFrame, numeric: list[str]) -> dict:
    """How much two sets of statements differ: 0 means not at all, except for the ratios, where that is 1."""
    xa, xb = histories(a, numeric)[0], histories(b, numeric)[0]
    ks = np.array([ks_2samp(a[f].drop_nulls(), b[f].drop_nulls()).statistic for f in numeric
                   if min(a[f].len() - a[f].null_count(), b[f].len() - b[f].null_count()) >= 200])
    features = [*numeric, *sc.CATEGORICAL]
    gaps = np.array([abs(a[f].null_count() / a.height - b[f].null_count() / b.height) for f in features])
    shares = []
    for f in sc.CATEGORICAL:
        pa, pb = (dict(t[f].drop_nulls().value_counts(normalize=True).iter_rows()) for t in (a, b))
        shares.append(sum(abs(pa.get(k, 0) - pb.get(k, 0)) for k in {*pa, *pb}) / 2)
    seen = [i for i in range(len(numeric)) if min((~np.isnan(xa[:, -1, i])).mean(), (~np.isnan(xb[:, -1, i])).mean()) > 0.5]
    corr = np.abs(_rank_correlations(xa[:, -1, seen]) - _rank_correlations(xb[:, -1, seen]))[np.triu_indices(len(seen), 1)]
    months = np.abs(_month_to_month(xa) - _month_to_month(xb))
    steps = [np.nanmedian(np.abs(np.diff(x[..., seen], axis=1)), axis=(0, 1)) for x in (xa, xb)]
    ratio = np.divide(steps[0], steps[1], out=np.full(len(seen), np.nan), where=steps[1] > 0)
    names = [numeric[i] for i in seen]
    summary = lambda v: {"typical": float(np.nanmedian(v)), "worst_5_percent": float(np.nanquantile(v, 0.95))}
    return {"numeric_distribution": summary(ks), "missing_rate": summary(gaps), "category_shares": summary(np.array(shares)),
            "correlation_between_features": summary(corr), "correlation_with_previous_month": summary(months), "size_of_monthly_change_ratio": {
                "typical": float(np.nanmedian(ratio)), **{f: float(ratio[names.index(f)]) for f in main_features()}}}


def told_apart(a: np.ndarray, b: np.ndarray) -> float:
    """ROC-AUC of a classifier trained to separate the two sets. 0.5 means it can't."""
    X, y = np.concatenate([a, b]), np.repeat([0, 1], [len(a), len(b)])
    score = np.zeros(len(y))
    for fit, check in StratifiedKFold(3, shuffle=True, random_state=SEED).split(X, y):
        model = lgb.LGBMClassifier(n_estimators=80, learning_rate=0.1, num_leaves=15, colsample_bytree=0.2, verbose=-1,
                                   random_state=SEED, n_jobs=6)
        score[check] = model.fit(X[fit], y[fit]).predict_proba(X[check])[:, 1]
    return float(roc_auc_score(y, score))


def realism(statements: pl.DataFrame, scorer: Scorer) -> dict:
    parts, keep = training_customers()
    rng = np.random.default_rng(SEED)
    count = statements[sc.IDX].n_unique()
    chosen = pl.Series(sc.IDX, rng.choice(keep[sc.IDX].to_numpy(), 2 * count, replace=False))
    halves = [pl.DataFrame({sc.IDX: chosen[:count]}), pl.DataFrame({sc.IDX: chosen[count:]})]
    tables = [pl.scan_parquet(parts).join(h.lazy(), on=sc.IDX, how="semi").collect() for h in halves]
    X = [aggregate(t.select(tables[0].columns)).select(pl.col(scorer.names).cast(pl.Float32)).to_numpy()
         for t in (statements, *tables)]
    return {"generated_vs_real": compare(statements, tables[0], scorer.numeric),
            "real_vs_real": compare(tables[1], tables[0], scorer.numeric),
            "told_apart_auc": {"generated_vs_real": told_apart(X[1], X[0]), "real_vs_real": told_apart(X[1], X[2])}}


def score_distribution(statements: pl.DataFrame, scorer: Scorer) -> dict:
    """The real side is the saved predictions of the single test run. Nothing is evaluated again."""
    results = scorer.score(statements)
    test = pl.read_parquet(TEST_PREDICTIONS)
    lgbm, gru = test["lgbm"].to_numpy(), test["gru"].to_numpy()
    real = {"lightgbm": scorer.ensemble.lgbm_probability(lgbm), "gru": gru, "ensemble": scorer.ensemble.probability(lgbm, gru)}
    report = {}
    for name, theirs in real.items():
        ours = np.array([r["scores"][name]["probability"] for r in results])
        bands = lambda p: {level: float(np.mean([risk_level(v) == level for v in p])) for level in BANDS}
        report[name] = {"generated_bands": bands(ours), "test_bands": bands(theirs),
                        "largest_gap_in_distribution": float(ks_2samp(ours, theirs).statistic)}
    return report


def main() -> None:
    require_free_memory()
    started = time.perf_counter()
    lap = lambda what: print(f"{time.perf_counter() - started:5.0f} s  {what}", flush=True)
    parts, _ = training_customers()
    statements = pl.read_parquet(STATEMENTS_FILE).select(list(pl.read_parquet_schema(parts[0])))
    scorer = Scorer()
    x, c, lengths, _ = sq.transform(statements, scorer.preprocess)
    report = {"customers": len(lengths), "statements": statements.height, "privacy": privacy(x, c, lengths)}
    lap("privacy")
    report["scores"] = score_distribution(statements, scorer)
    lap("scores")
    report["realism"] = realism(statements, scorer)
    lap("realism")
    REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
