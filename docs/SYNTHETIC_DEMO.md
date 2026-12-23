# The illustrative customers

The competition data can't be published, so the public site shows 2,000 generated customers instead. Their IDs start with
`ILL-`. **They are not real people, and nothing on the site measures accuracy with them.** They show how the models score one
customer, and what changes a score. The models' measured accuracy, on real held-out customers, is in the
[model card](MODEL_CARD.md).

Every page with these customers starts with this label, which can't be closed:

> Illustrative customers: generated from aggregate statistics, not real people. These scores are real outputs of the models
> trained on real data; the models' measured accuracy on real customers is on the Performance page.

## How they are generated

[`ml/amex/synthetic.py`](../ml/amex/synthetic.py) fits a **Gaussian copula** on the training split only (321,239 customers).
There is one for customers who defaulted and one for the others. Each keeps two kinds of summary, and no row of the data:

1. **What each column looks like:** 1,001 quantiles of every feature on each of the 13 statements, how often it is missing, and
   how often each category occurs. The number of statements and the day of the month are columns too.
2. **How the columns move together:** one correlation matrix over all of them, across features and months.

New histories are drawn from these summaries with a fixed seed, in the same proportion of defaulters as the training split.

A plain copula made values jump two to four times too much from month to month. Real features mostly stay still and sometimes
jump. The model therefore also learns how steady each feature is over a customer's months, and gives the changes that size.

## Are they far enough from real people?

[`ml/amex/synthetic_checks.py`](../ml/amex/synthetic_checks.py) compares every generated customer with every real training
customer. The rule: **none may be closer to a real customer than the closest 1% of real customers are to each other.** The
closest 1% was measured on 10,000 real customers.

| Distance to the nearest real customer | Limit | Closest generated customer | Closer than the limit |
| --- | --- | --- | --- |
| Latest statement | 0.201 | 0.226 | **0 of 2,000** |
| Whole history | 0.275 | 0.383 | **0 of 2,000** |

Distances are per feature, in standard deviations. This check covers copies and near-copies. It isn't a formal privacy
guarantee such as differential privacy.

## Do they look like real data?

The second column compares two random samples of real customers. No generator can be expected to do better than that.

| Typical difference | Generated and real | Real and real |
| --- | --- | --- |
| Distribution of a numeric feature (KS distance) | 0.013 | 0.013 |
| Share of missing values | 0.0006 | 0.0002 |
| Shares of the categories | 0.008 | 0.011 |
| Correlation between two features | 0.029 | 0.020 |
| Correlation with the month before | 0.043 | 0.007 |

The risk bands spread as they do on the real test customers:

| Model | Generated: low / medium / high | Test: low / medium / high |
| --- | --- | --- |
| LightGBM | 72.0% / 7.2% / 20.8% | 71.0% / 9.6% / 19.4% |
| GRU | 71.9% / 7.8% / 20.3% | 71.5% / 9.5% / 19.0% |
| Ensemble | 72.5% / 7.0% / 20.5% | 71.9% / 9.0% / 19.1% |

### Where they fall short

- **A classifier can tell them from real customers almost every time** (ROC-AUC 0.9999, where 0.5 would mean it can't). Single
  features and pairs look right, but finer patterns between many features at once are lost.
- **The most important features still move too much** from month to month: 1.7 to 2.3 times as much as in real data for six
  of the eight sliders, and almost five times for `B_2`. `R_1` is right. The typical feature is right (ratio 1.02).
- **Low-risk customers score a little too high.** The largest gap between the score distributions is 0.19 for LightGBM, 0.09 for
  the GRU and 0.15 for the ensemble.

So they are good enough to show how the site works. They are not a substitute for the data: don't train or evaluate on them.

All figures above come from [`synthetic_checks.json`](synthetic_checks.json).

## How they are scored

The trained LightGBM and GRU models score them, through the TypeScript code in
[`frontend/scoring/`](../frontend/scoring). The published scores and the what-if panel use the same code. A test compares it with
Python on 1,000 of these customers: every model input has to be identical to float32 precision, and every score within 0.00001.

**The ensemble differs slightly from the evaluated one.** The ensemble ranks a new score against the validation scores. The
published test results use all 68,837 of them. The site uses a table of 1,001 percentiles instead, so that no real customer's
score is stored with it. Recomputed on the validation customers, 0.37% get a probability that differs by more than 0.00001,
and the largest difference is 0.055. The published test results are not affected.

## The what-if panel

- **Eight sliders:** the features with the largest SHAP values on test customers.
- **Limits:** the 1st to 99th percentile of the training split. The models' scores are only meaningful inside the range they
  were trained on, so the scoring function refuses anything outside it.
- **Latest statement** changes one month. **All months** moves every month by the same amount and stops at the limits, so the
  shape of the history is kept. If the latest value was missing, every month gets the new value.
- **One slider moves one feature.** In real data, features move together, so a changed customer may be an unlikely one.
- **Reasons** are SHAP values for LightGBM, computed again for each change. They show what the model used, not causes.
- **If scoring fails,** the panel returns to the original customer and says so. It never estimates.

The models run in a private function. It accepts an `ILL-` ID, a scope and slider values, and nothing else. The model files are
in a private repository and never in the public files, which every build checks.

## Make them again

With your own copy of the data and the trained models, from the repository root:

```
python -m ml.amex.synthetic          # generate the customers
python -m ml.amex.synthetic_checks   # privacy and realism
python -m ml.amex.serving_export     # the private scoring package
cd frontend && npm run illustrative  # score them and write the public files
```
