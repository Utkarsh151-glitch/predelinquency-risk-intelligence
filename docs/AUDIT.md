# Audit before the real-data rebuild

State of the repo at commit `37bd9eb` (`main`), before moving from simulated data to the
[American Express Default Prediction](https://www.kaggle.com/competitions/amex-default-prediction) dataset.

**How it was checked:** the backend and dashboard were run locally against MongoDB 7 loaded with all 100,000
simulated customers. Every endpoint was called and every page was opened.

## Summary

- The app runs. `ml/evaluate_model.py` reproduces the committed metrics exactly (AUC 0.9968 on simulated labels).
- The API structure, MongoDB access and dashboard layout can be kept.
- The model, features, input schemas and most of the content on the customer pages must be replaced.
- Several dashboard charts are generated in the browser from formulas, not from data. They must go whatever
  happens to the model.

## 1. What depends on simulated-only fields

AmEx features are anonymized and normalized (`D_*`, `S_*`, `P_*`, `B_*`, `R_*`). There is no salary, EMI,
savings, UPI, cash-withdrawal or auto-debit field, and there are no currency amounts.

### Endpoints

| Endpoint | Simulated-only dependency | Plan |
|---|---|---|
| `GET /` | None | Keep |
| `GET /model-metrics` | Content only; reads `ml/metrics.json` | Keep the route, new schema for three models |
| `GET /portfolio-summary` | None, but the counts are hard-coded | Rewrite as a MongoDB count |
| `GET /customers` | Returned documents contain salary, EMI and balance features | Keep paging, new document schema |
| `GET /customers/{id}` | Same | Keep the route, new schema with statement history |
| `GET /customers/{id}/explain` | Same; the method is not a real attribution (section 3) | Replace with SHAP reasons |
| `GET /alerts` | Same; the dashboard never calls it | Keep, new schema |
| `POST /predict` | Needs six months of salary, EMI, balance and similar | Replace the input schema |
| `POST /analyze` | Fully: a hand-written rule on salary delay, UPI lending, ATM use and similar | Propose removal |
| `GET /aggregator/{id}` | Fully: random numbers seeded by the ID, returned even for customers that do not exist | Propose removal |

### Pages

| Page | Simulated-only dependency | Plan |
|---|---|---|
| Dashboard | "EMI Ratio" and "Balance Trend (INR/mo)" columns | Keep the layout, replace the columns |
| Customers | EMI ratio, balance trend and failure rate columns | Keep the layout, replace the columns |
| CustomerDetail | Almost everything: stability grid, trend charts, interpretation text | Rebuild |
| PortfolioRisk | None directly, but the monthly trend is invented | Keep the layout, remove the trend |
| ModelIntelligence | None directly, but the ROC curve, slider and matrix are invented | Rebuild |
| Alerts | "Top contributing factor" uses salary, EMI and balance fields | Keep the layout, use reason codes |
| AccountAggregator | Fully; describes a data source that does not exist. Not routed | Propose removal |
| Login | None. Not routed, and it checks no credentials | Propose removal |

## 2. Reuse and replace

**Reuse**

- FastAPI app and route structure, and the `app/config.py` environment handling.
- MongoDB query layer: indexes, sort/skip/limit paging, upsert ingestion.
- `app/model_metrics_engine.py`: already serves metrics from a file.
- `app/aws_clients.py`: already off by default and returns early when disabled.
- React shell, sidebar, KPI cards, risk badges, tables, importance chart and theme. Lint and build both pass.
- `render.yaml` and the Vercel configuration.

**Replace**

- `data/predelinquency_risk_dataset.csv`, `feature_engineering.py`, `ml/train_model.py`, `ml/evaluate_model.py`,
  `ml/risk_model.pkl` (37 MB) and `ml/metrics.json`.
- `app/predict_engine.py`, `app/risk_engine.py`, `app/models.py`, and the explanation and summary code in
  `app/production_inference_engine.py`.
- `frontend/src/utils/riskTransforms.js` and the page content listed above.

**Dead code (proposed for removal)**

- `app/time_series_engine.py`, `anomaly_engine.py`, `intervention.py`, `logging_engine.py` and `playbook_agent.py`.
  Nothing imports them, and all five fail on import: four need packages missing from `requirements.txt`, and
  `intervention.py` imports a name that no longer exists. `anomaly_engine.py` would also fit its detector on random
  noise.
- `frontend/src/components/`: `AIInsightPanel`, `HighRiskTable`, `RiskDonutChart`, `RiskSummaryCard` and
  `SavingsTrendChart` are never imported.

## 3. Hard-coded or invented values

### Shown to users

| Where | Problem |
|---|---|
| `app/production_inference_engine.py`, `get_portfolio_summary` | Returns fixed counts. They match the simulated data today, but would stay the same for any other data |
| `ModelIntelligence.jsx`, `buildRocCurve` | The ROC curve is a formula based on the AUC value, not a measured curve |
| `ModelIntelligence.jsx`, threshold slider | Moves precision and recall along a straight line. At 0.8 it shows precision 0.9990 and recall 0.7575; the measured values are 0.9963 and 0.8047 |
| `ModelIntelligence.jsx`, confusion matrix | Back-calculated from precision and recall with an assumed 30% positive rate |
| `ModelIntelligence.jsx`, "Last Training Time" | Shows the time the page was opened |
| `ModelIntelligence.jsx`, governance panel | Fixed model type, feature count and version. "Dataset Size" shows the test-set size |
| `riskTransforms.js`, `buildMonthlyRiskTrend` | The "Sep to Feb" trend is the current count multiplied by fixed coefficients |
| `CustomerDetail.jsx`, `buildBehaviorSeries` | Monthly salary, balance and spend lines are rebuilt from averages and slopes; spend assumes 22% of salary |
| `HighRiskTable.jsx` | Three invented customers (component is unused) |

### Misleading logic

- **Explanations are not attributions.** `/predict`, `/explain` and CustomerDetail rank features by
  `global importance × log(1 + |value|)`. This ignores direction and favours fields with large units.
- **The Alerts "top factor" compares raw values across units**, so the balance slope in INR nearly always wins over
  ratios.
- **`mode=random` is not random.** It returns customers in ID order, and Dashboard, Customers and Alerts all use it.
- **Paging exists only in the API.** Customers loads the first 200 rows, and its search and filters cover only those.
- **Dashboard KPIs describe those 200 customers**, while PortfolioRisk shows 100,000 (26.5% against 27.8% high risk).

### Configuration

- `app/main.py` allows every CORS origin and ignores the `ALLOWED_ORIGINS` setting it imports.
- Risk cut-offs (0.70 and 0.40) are repeated in two files with different boundary handling (`>=` and `>`).
- `frontend/src/services/api.js` falls back to the production API, so a local dashboard without configuration
  silently reads live data.
- The model is loaded twice at startup, in `predict_engine.py` and `production_inference_engine.py`.
- There are no tests and no CI workflow.

No credentials were found in the current files, and no `.env` file or MongoDB connection string with a password was
found in the git history.

## 4. Points to settle for the rebuild

1. **Public demo and data rules.** The dataset is "Subject to Competition Rules". A live demo that shows statement
   histories for about 5,000 real customers may count as redistributing the data. Check the rules before Phase 5.
2. **The published sample is subsampled.** Kaggle states that the negative class was subsampled at 5% and receives a
   20x weight in the competition metric. The metric must apply that weight, including in its top-4% part.
   Calibrated probabilities will describe this sample, not the real default rate, and must be labelled that way.
3. **Memory.** The current API process uses about 267 MB locally with the Random Forest loaded, against Render's
   512 MB. The replacement should stay below that.
