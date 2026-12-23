# Data

The models are trained and evaluated on the American Express Default Prediction dataset from Kaggle. This file
explains where the data comes from, what it means, how it is split, and what may be done with it. The full measured
tables are in [DATA_SUMMARY.md](DATA_SUMMARY.md), which a script generates from the converted files.

## Source and citation

> Addison Howard, AritraAmex, Di Xu, Hossein Vashani, inversion, Negin, and Sohier Dane. American Express - Default
> Prediction. https://www.kaggle.com/competitions/amex-default-prediction, 2022. Kaggle.

Only two of the four competition files are used:

| File | Size | Use |
| --- | --- | --- |
| `train_data.csv` | 16,393,283,688 bytes | One row per customer per monthly statement |
| `train_labels.csv` | 30,747,190 bytes | One label per customer |

The competition test set has no public labels, so it can't be used to measure a model. The test split in this project
is held out from the labelled training customers instead. Its scores are therefore not comparable one-to-one with the
Kaggle leaderboard.

## Usage rules

The [competition rules](https://www.kaggle.com/competitions/amex-default-prediction/rules) list data access and use as
"Competition Use Only". They also say:

- "You may access and use the Competition Data only for participating in the Competition and on Kaggle.com forums."
- You agree not to "transmit, duplicate, publish, redistribute or otherwise provide or make available the Competition
  Data to any party not participating in the Competition."

**Read strictly, these rules don't cover a portfolio project.** This repository has no special permission from
Kaggle or American Express. Anyone who reproduces it must accept the rules with their own Kaggle account and decide
whether their use fits them.

What this project does to limit exposure:

- It publishes code, documents and aggregate results only. Documents hold totals and rates, never values for an
  individual customer.
- No raw or converted data, customer ID lists, Kaggle credentials or model files are committed. `.gitignore` covers
  them, and `scripts/download_data.py` fetches the data with your own account.

### What the public demo may show

| Public site | Only when run locally with your own copy of the data |
| --- | --- |
| Metrics measured on the test split | Score, risk band and reasons for a customer |
| Plots measured on the test split | Statement history of a customer |
| Portfolio-level counts | Raw or processed feature values |
| Generated customers, labelled as not real | |

The site also publishes 1st and 99th percentiles of 15 features, as slider limits and chart scales. The generated customers
come from aggregate statistics of the training split: see [SYNTHETIC_DEMO.md](SYNTHETIC_DEMO.md).

## What is being predicted

`target` is 1 if the customer defaulted. Kaggle defines this by watching the 18 months after the customer's latest
statement: a customer who does not pay the amount due within 120 days of that statement counts as a default.

## Features

Each statement has 188 features plus the customer ID and the statement date (`S_2`). American Express anonymized and
normalized them, so only the group is known, not what a feature measures.

| Prefix | Group | Features |
| --- | --- | --- |
| `D_*` | Delinquency | 96 |
| `S_*` | Spend | 21 |
| `P_*` | Payment | 3 |
| `B_*` | Balance | 40 |
| `R_*` | Risk | 28 |

Eleven are categorical, as listed on the competition's data page: `B_30`, `B_38`, `D_114`, `D_116`, `D_117`, `D_120`,
`D_126`, `D_63`, `D_64`, `D_66` and `D_68`. `D_63` and `D_64` are text. In `D_64`, "-1" is a category of its own and is
different from a missing value.

## Things to know before modelling

- **The class balance is not real.** Kaggle kept only 5% of non-defaulters, so 25.89% of customers here defaulted. The
  competition metric gives each non-defaulter a weight of 20 to adjust for this. Any calibrated probability in this
  project is relative to this subsampled dataset and is not a real-world default rate.
- **Missing values are common.** 66 features have none, but 30 are missing in more than half of the statements, and 18
  of those in more than 90%.
- **Most histories are complete.** 84.12% of customers have all 13 statements. The rest default more often: 33.57% of
  customers with one statement, compared with 23.18% of customers with 13.
- **The period is short.** Statements run from March 2017 to March 2018. The splits are by customer and not by time, so
  the results say nothing about how the models hold up in later years.

## Splits

Customers are split 70/15/15, stratified on the target, with seed 42. All statements of a customer stay in one split.

| Split | Customers | Statements | Default rate |
| --- | --- | --- | --- |
| Train | 321,239 | 3,871,147 | 25.89% |
| Validation | 68,837 | 830,383 | 25.89% |
| Test | 68,837 | 829,921 | 25.89% |

Anything that learns from data is fitted on the training split. Validation is used for tuning, choosing the ensemble
weight and calibration. The test split is used once, at the end. `tests/test_splits.py` fails if a customer appears in
two splits. The summary lists a fingerprint of each ID list, so a rebuilt split can be compared with this one.

## Rebuilding the data

Accept the competition rules, save a Kaggle API token as `~/.kaggle/access_token`, then run these from the repo root:

```
pip install -r requirements-ml.txt
python scripts/download_data.py
python -m ml.amex.convert
python -m ml.amex.verify
python -m ml.amex.splits
python -m ml.amex.summary
```

Conversion reads the CSV in chunks and writes 2.75 GiB of parquet, with numbers stored as float32 and categories as
small integers. It stops if free memory falls below 1 GiB. Verification compares the row and customer counts, the missing
count of every column, the sum, minimum and maximum of every numeric column (allowing for float32 rounding), and all
values in 200 random rows with the CSV.
