# Resume bullets

Every figure is measured. The table below says where each one comes from.

- **Compared three default-risk models on 458,913 real credit card customers** (5.5 million monthly statements): LightGBM scored
  0.795 on the competition's weighted metric (ROC-AUC 0.963) on 68,837 held-out customers, a PyTorch GRU 0.790 and their
  ensemble 0.797. Committed the evaluation plan before the single test run, and reported the ensemble as a tie from its paired
  bootstrap interval.
- **Built the training pipeline to fit a 16 GB laptop:** converted a 15.3 GiB CSV to 2.75 GiB of verified Parquet in chunks,
  within 2.0 GiB of memory, and trained the GRU from memory-mapped sequences in about a minute per run, using 0.28 GiB of
  GPU memory.
- **Shipped a React and TypeScript site with live what-if scoring and SHAP reasons.** Rewrote the model scoring in TypeScript as
  a private serverless function, with a CI test that holds it to within 0.00001 of Python on 1,000 generated customers. Kept
  all customer data and model files out of the public build.

## Sources

| Figure | Source |
| --- | --- |
| Model scores, ROC-AUC, tie, 68,837 test customers | [`ml/metrics.json`](../ml/metrics.json) |
| 458,913 customers, 5.5 million statements | [DATA_SUMMARY.md](DATA_SUMMARY.md) |
| 15.3 GiB CSV | The file size in [DATA.md](DATA.md): 16,393,283,688 bytes |
| 2.75 GiB of Parquet, 2.0 GiB of memory | The conversion log, written by `ml/amex/convert.py` |
| About a minute, 0.28 GiB of GPU memory | The logs of the two final GRU runs, written by `ml/amex/train_gru.py` |
| 0.00001 on 1,000 generated customers | [`parity.test.ts`](../frontend/scoring/parity.test.ts), which runs in CI |

The logs are not in git. The conversion and the training write them again.
