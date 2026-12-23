# Plan for the final test

Written and committed before the test split was used for anything. No test features, sequences or predictions existed at
this point. The test split is evaluated once, with the choices below, and all results are published whatever they show.

## Fixed choices

**LightGBM.** Exactly the model trained earlier on the training split. It is not retrained on train plus validation,
because validation has to stay out of training to be usable for the blend weight and the calibration.

**GRU.** The average of the predicted probabilities of the two final runs, seeds 42 and 43. An average is steadier than
one seed.

**Ensemble.** A weighted rank average: **GRU weight 0.40, LightGBM weight 0.60**.

- The weight was chosen on validation, where the score is nearly flat for GRU weights from 0.30 to 0.55. 0.40 is a round
  value near the middle of that region. It is not the single best point, because the differences inside the region are
  smaller than chance.
- Ranks are percentiles measured against the validation scores, with straight lines between neighbouring scores. Test
  customers are not ranked against each other, so a customer's score doesn't depend on who else is being scored.

**Calibration.** Isotonic regression fitted on validation, once for the ensemble and once for LightGBM alone.
Calibrated probabilities are relative to this subsampled dataset, in which Kaggle kept only 5% of non-defaulters. They
are not real default rates.

- Isotonic regression gives many customers the same probability. Ranking metrics therefore use the scores before
  calibration.
- The GRU alone is not calibrated, so its Brier score is for its own probabilities. The ensemble's raw score is a rank
  and not a probability, so it only has a calibrated Brier score. LightGBM gets both.

## Fingerprints of the models

The evaluation script stops if a model file doesn't match its SHA-256 here.

| File (not in git) | SHA-256 |
| --- | --- |
| `models/lgbm/model.txt` | `dfe53426d6944809b7991d7c82cd853d61e7ca55c9b308a5301c81aa96112389` |
| `models/gru/final-seed42/best.pt` | `fa732bef2e77e5cce3ede5f372668625c442f20fa2ab3d2068bc3af729434db0` |
| `models/gru/final-seed43/best.pt` | `5c42f52cb3216a2d740c31e36e329cdc896a007ad2257e3833b8a8da364eca73` |

## What is reported

For LightGBM, the GRU and the ensemble, on all 68,837 test customers:

- the weighted AmEx metric and its two parts (normalized Gini and top-4% capture)
- unweighted ROC-AUC and PR-AUC
- precision and recall in the riskiest 4% and 10% of customers
- Brier score and a calibration table with 10 equal groups
- 95% bootstrap intervals for every number in the results table: 1,000 resamples of the test customers, seed 42

Paired differences on the same resamples, with 95% intervals: **ensemble minus LightGBM** and **GRU minus LightGBM**.

The same run also saves the points for the ROC and PR curves and the precision and recall at each probability
threshold. The plots and the dashboard need them, and this way the test split doesn't have to be used again.

## How the results will be read

The main comparison is ensemble minus LightGBM on the weighted AmEx metric. If its 95% interval contains zero, the
result is reported as a tie, and the ensemble is not described as better.

The intervals cover the choice of test customers only. They don't cover retraining the models with other seeds.

## Running it once

The script refuses to evaluate the test split if test predictions already exist, or if the code or this plan has
uncommitted changes. It is tried out on validation first. If the test run has to be repeated for any reason, the model
card will say so and why.
