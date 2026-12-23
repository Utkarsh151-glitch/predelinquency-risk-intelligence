# Dashboard design

The plan for the new frontend, written before any code. It explains real model results to a reader who may have two
minutes or twenty, and it never shows a number that wasn't measured.

The numbers in the wireframes come from `ml/metrics.json` and `docs/DATA_SUMMARY.md`. Customers in the wireframes are
made up.

## 1. Principles

1. **State the finding, then show it.** Each section has a heading that says what the chart shows, the chart, and one or
   two sentences of interpretation.
2. **Show the uncertainty.** An estimate with a measured interval is always drawn with it.
3. **Say what isn't known.** Caveats sit next to the result they limit, not on a separate page only.
4. **Keep still.** Nothing moves on load. Only a user's change causes a transition, and it takes under 200 ms.
5. **Fail openly.** If the data file is invalid, the page says so and shows no numbers.

## 2. Pages

| Page | Address | Data | Published |
| --- | --- | --- | --- |
| Overview | `/` | Static JSON | Yes |
| Model comparison | `/models` | Static JSON | Yes |
| Performance | `/performance` | Static JSON | Yes |
| Calibration | `/calibration` | Static JSON | Yes |
| What drives risk | `/drivers` | Static JSON | Yes |
| Data | `/data` | Static JSON | Yes |
| Method | `/method` | Static JSON | Yes |
| Illustrative customers | `/illustrative` | Static JSON, loaded on demand | Yes |
| Illustrative customer | `/illustrative/:id` | Static JSON and the scoring function | Yes |
| Customers | `/local/customers` | API on this computer | Never |
| Customer detail | `/local/customers/:id` | API on this computer | Never |

The first seven pages read in order as one report, and each ends with a link to the next. The illustrative customers are a
separate section of the menu, because they are a demonstration and not a result.

**Local pages** are left out of the public build when it is made, not just hidden. In a local build they appear in the menu
once the app has found the API on this computer.

**Every page ends with the same footer:** "Built by Utkarsh Vaibhav", with links to GitHub, LinkedIn, the repository, the
model card and the data rules.

**Two pages have no menu entry:** a 404 page for unknown addresses, and an error page for an invalid data file. The error
page says what is wrong and shows no results.

### Link previews

Each public page has its own title, description, and Open Graph and Twitter card tags, written into its HTML file when the
site is built, because most preview tools don't run JavaScript. They share one image, 1200 × 630 px: the Overview's
model comparison chart. The build draws it from the JSON file, so it can't differ from the page.

## 3. Look

### Type

- **IBM Plex Sans** for text and **IBM Plex Mono** for numbers in tables, charts, inputs and IDs. Numbers inside a sentence
  stay in Sans. The two are drawn as a pair, stay readable at small sizes and have a character of their own.
- Two weights of each, served from our own site. No request goes to a font service. Total: about 76 KB.
- `font-variant-numeric: tabular-nums` wherever numbers line up.

| Use | Size / line height | Weight |
| --- | --- | --- |
| Page title | 36 / 42 px (28 / 34 on phones) | Sans 600 |
| Section heading, the finding | 24 / 31 px (21 / 28) | Sans 600 |
| Chart title | 17 / 24 px | Sans 600 |
| Body | 17 / 27 px | Sans 400 |
| Caption, axis, table | 14 / 20 px | Sans 400, numbers in Mono 400 |
| Headline number, Overview only | 56 / 60 px (44 / 48) | Mono 500 |

### Layout

- One reading column of up to 68 characters. Charts and tables may use up to 1,040 px.
- Text aligns left. Space and rules separate sections, not boxes. No shadows, and corners of 2 px on controls only.
- Spacing steps: 4, 8, 16, 24, 40, 64 px. Page margin: 40 px, or 16 px on phones.
- The menu is a row at the top. Below 1,080 px, where the row no longer fits, it becomes a "Contents" button that opens the full list.

### Colour

Contrast is measured with the WCAG formula. Text needs 4.5, and lines and marks need 3.

| Token | Use | Light | Contrast | Dark | Contrast |
| --- | --- | --- | --- | --- | --- |
| `--surface` | Page | `#ffffff` | | `#17191b` | |
| `--panel` | Table header, inputs | `#f4f5f6` | | `#212427` | |
| `--ink` | Text | `#1a1c1e` | 17.1 | `#eceef0` | 15.2 |
| `--muted` | Captions, axis text | `#5a6067` | 6.4 | `#a6adb4` | 7.8 |
| `--axis` | Axis lines, zero lines | `#858b92` | 3.4 | `#7d848b` | 4.7 |
| `--rule` | Grid, separators (decorative) | `#d9dcdf` | 1.4 | `#363b40` | 1.6 |
| `--accent` | Links, buttons, focus, sliders | `#565c00` | 7.2 | `#b4ba52` | 8.5 |
| `--lightgbm` | LightGBM ● | `#2a78c4` | 4.6 | `#338ced` | 5.1 |
| `--gru` | GRU ■ | `#cf5a12` | 4.1 | `#e76624` | 5.3 |
| `--ensemble` | Ensemble ◆ | `#008a72` | 4.3 | `#00a888` | 5.8 |

- **Model colours** are fixed on every page and used for nothing else. They pass a simulation of red-green colour blindness
  in both modes. With tritanopia, a rare form, blue and green look alike. Each model therefore also has its own marker shape
  and a written label.
- **Model names in text stay in ink**, with the coloured marker beside them.

| Risk band | Light | Its text | Dark | Its text |
| --- | --- | --- | --- | --- |
| Low, below 0.40 | `#e6d6e2` | ink, 12.3 | `#43303f` | ink, 10.4 |
| Medium, 0.40 to 0.70 | `#b07aa3` | ink, 5.0 | `#7a4a70` | ink, 5.9 |
| High, from 0.70 | `#6a1f5b` | white, 10.7 | `#c43c96` | white, 4.7 |

The risk bands are steps of one hue, so they keep their order in greyscale. "High" has the
strongest colour in both modes. A band is always written out, never shown by colour alone.

## 4. Charts

**Library:** Observable Plot, as you suggested. I found no strong reason against it. It draws intervals, facets and direct
labels well. Recharts goes once nothing uses it.

Every chart has the same frame:

```
 Finding as the chart title
 Subtitle: what is measured, unit, and "axis starts at 0.78" if it doesn't start at zero
 ┌──────────────────────────────────────────────────────────────┐
 │  chart, with labels on the marks                             │
 └──────────────────────────────────────────────────────────────┘
 Source: 68,837 test customers, evaluated once.        [ Show data ]
```

- "Show data" opens the same numbers as a table. The full table on Model comparison starts open from 900 px.
- Bars start at zero. A dot or line chart may zoom in, and then the subtitle says so.
- Tooltips repeat numbers from the table and never hold anything else.
- On phones, charts are redrawn for the width, not shrunk. Wide tables scroll inside their own frame.

**Headings can't contradict the data.** Numbers in sentences come from the JSON file, and a rule picks each heading that
states a result. The rules were written before the calibration bins were counted, and a test checks each one.

| Heading | Rule |
| --- | --- |
| Model comparison | "Ties" if the interval of the difference contains zero, otherwise "better" or "worse" |
| Closeness of the metrics | The largest distance between two models on any metric, rounded up to two decimals |
| Performance | "All three models rank defaulters well above non-defaulters" if the lower end of every ROC-AUC interval is at least 0.90. "Above" without "well" if every lower end is over 0.50. Otherwise "Not every model ranks defaulters better than chance" |
| ROC and precision-recall titles | The lowest of the three models at 5% false alarms, and with half of the defaulters found, rounded down |
| Calibration | One verdict per model. "Matches what happened" if every observed 95% interval contains the predicted value and no gap is over 5 percentage points. If only the gaps pass, the heading says how many bins miss. If a gap is over 5 percentage points, it gives the largest gap |
| Feature groups | Names the fewest groups that together carry at least 75% of the total |
| Top feature | How many times larger it is than the next: "almost" up to 0.35 below a whole number, otherwise "more than". Below 1.65 times, no feature "stands out" |
| Statements per customer | "Most" above 50%. "Default more often" only if the interval of every shorter history is above the interval of the longest |
| Missing values | The group with the highest average |
| Class balance | One in so many, from the default rate |

With 20 bins, about one interval would miss by chance even if the calibration were perfect. The page says this next to the
heading.

The limits haven't changed since they were written. After the first count, the calibration heading was split by model, because one
verdict for both hid that only the ensemble misses.

## 5. Public pages

### Overview

Order: question, answer, evidence, data, caveat, where to go next.

```
 PRE-DELINQUENCY RISK   Overview  Models  Performance  Calibration  Drivers  Data  Method │ Illustrative customers  ◐
 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 Which credit card customers will stop paying?
 Three models read up to 13 monthly statements and rank customers by the risk of default: not paying
 the amount due within 120 days of the latest statement.

 0.797     Ensemble, weighted AmEx metric on 68,837 test customers
           95% interval 0.791 to 0.803. A perfect ranking scores 1.

 In practice: if a bank reviewed the riskiest 10%, 96.5% of them would really default, and they would include
 37.3% of all defaulters. Relative to this subsampled dataset.

 A simple blend only ties with the best single model
 Weighted AmEx metric, 95% interval. Axis starts at 0.78.
   Ensemble ◆            ├────────◆────────┤        0.797
   LightGBM ●          ├────────●────────┤          0.795
   GRU      ■    ├─────────■─────────┤              0.790
            0.780      0.785      0.790      0.795      0.800      0.805
 Source: ml/metrics.json                                                                     [ Show data ]
 The intervals of the ensemble and LightGBM overlap. The proper test measures their difference on the same
 resampled customers, and it shows a tie.

 458,913 customers        5,531,451 statements        March 2017 to March 2018

 Read this first
 Kaggle removed 95% of the customers who paid, so 25.9% default here. That is not a real default rate.
 The test customers come from the labelled training data, so scores don't compare with the Kaggle
 leaderboard.

 Read on: links to the other six pages, each with one sentence
```

The headline number appears once and is the only large number on the site.

### Model comparison

Order: the main comparison, then all differences, then all metrics, then the table.

```
 The ensemble ties with LightGBM on the main metric, and the GRU is worse
 Difference from LightGBM on the same resampled customers, 95% interval
                                   worse  │  better
   Ensemble ◆                            ├┼──◆──┤               +0.0016   tie
   GRU      ■          ├──────■──────┤    │                     −0.0046   worse
                    −0.008      −0.004    0      +0.004
 On ROC-AUC and PR-AUC the ensemble is ahead by 0.0005 and 0.0016. That is more than chance, but too
 small to matter much in practice.

 The models are within 0.01 of each other on every metric
 One small chart per metric, each with its own labelled range
 ┌ Weighted AmEx ─────┐ ┌ Gini part ─────────┐ ┌ Top-4% capture ────┐ ┌ ROC-AUC ───────────┐
 │ ◆     ├──◆──┤      │ │ ◆      ├─◆─┤       │ │ ◆     ├───◆───┤    │ │ ◆       ├◆┤        │
 │ ●    ├──●──┤       │ │ ●     ├─●─┤        │ │ ●    ├───●───┤     │ │ ●      ├●┤         │
 │ ■  ├──■──┤         │ │ ■   ├─■─┤          │ │ ■  ├───■───┤       │ │ ■     ├■┤          │
 └────────────────────┘ └────────────────────┘ └────────────────────┘ └────────────────────┘
   … PR-AUC, precision and recall in the riskiest 4% and 10%, Brier score (lower is better)

 All numbers   [table: 11 metrics × 3 models, with intervals]
 Not applicable: the ensemble has no uncalibrated Brier score, and the GRU alone was not calibrated.

 Which one to use? LightGBM: a single model that ties the ensemble on the main metric and explains each
 score exactly.
```

### Performance

Order: overall ranking, then the choice of a cut-off.

```
 All three models rank defaulters well above non-defaulters
 ┌ ROC curve ───────────────────────┐   ┌ Precision-recall curve ──────────┐
 │        LightGBM 0.963            │   │ ────────────╮                    │
 │        GRU 0.962                 │   │   ○ top 4%   ╲  ○ top 10%        │
 │        Ensemble 0.963            │   │               ╲                  │
 └──────────────────────────────────┘   └──────────────────────────────────┘
 View: (•) Full range  ( ) Zoomed in, where the curves differ

 Move the cut-off to trade missed defaulters against false alarms
 Model  (•) LightGBM ( ) GRU ( ) Ensemble
 Flag customers with a probability of at least  [ 0.50 ]  ──────────●──────────  0.01 to 0.99
   Flagged 25.5% of customers      Precision 82.2%      Recall 80.9%

   Counts:  (•) Customers  ( ) Weighted, each non-defaulter counted 20 times
                          Flagged             Not flagged
   Defaulted              14,415 found         3,409 missed
   Did not default         3,123 false alarms 47,890 correctly left alone
 Probabilities are relative to this subsampled dataset, not real default rates.
```

- The full ROC chart says so on the chart when the curves overlap almost exactly (never more than 2 percentage points apart
  from 1% false alarms onwards), and points to the zoomed view: 0 to 20% false alarms, 70 to 100% found.
- Both curves mark the riskiest 4% and 10% of customers. These count every customer once, unlike the 4% inside the AmEx
  metric.
- The number input accepts typing, and the arrow keys move both controls by 0.01.
- Numbers are read from the measured table for that cut-off and never interpolated.
- Switching to weighted counts changes every figure, not only the matrix, so they always agree.

### Calibration

```
 LightGBM's predicted risk matches what happened in all 10 bins; the ensemble misses 2 of 10
 ┌ LightGBM, calibrated ────────────┐   ┌ Ensemble, calibrated ────────────┐
 │ 100%                         ●   │   │                              ◆   │
 │                       ●  ┈       │   │                       ◆  ┈       │
 │ observed        ●  ┈             │   │                 ◆  ┈             │
 │            ┈ perfect             │   │            ┈ perfect             │
 └──────────────────────────────────┘   └──────────────────────────────────┘
 ┌ Customers per bin ───────────────┐   ┌ Customers per bin ───────────────┐
 │ █▂▁▁▁▁▁▁▂▅                       │   │ █▂▁▁▁▁▁▁▂▅                       │
 └──────────────────────────────────┘   └──────────────────────────────────┘
   0%      predicted probability  100%
 Relative to this subsampled dataset, not real default rates.
```

The evaluation's own table uses ten groups of equal size, so its histogram would be flat. The generator counts the saved
test predictions again in ten bins of equal width, each with a 95% interval for the observed rate. The marks are small and
the intervals have end caps, because most intervals are narrower than a normal mark.

### What drives risk

```
 Balance, delinquency and payment features carry most of the weight
 Mean absolute SHAP value, log-odds. LightGBM on 10,000 test customers.
   Balance       ████████████████████████████  1.01
   Delinquency   ██████████████████████████    0.96
   Payment       ████████████████████████      0.89
   Spend         ████████                      0.31
   Risk          ████████                      0.30

 One feature, P_2, counts almost five times as much as the next
   Payment   P_2 ████████████████████ 0.87   P_3 █ 0.05
   Delinq.   D_39 ████ 0.19   D_48 ███ 0.15   D_42 ███ 0.11
   …

 American Express anonymized the features, so only the group is known, not what P_2 measures.
 These values describe what the model uses. They don't show what causes a default.
```

The bars use a neutral ink tone, because they show feature groups and not models. A sixth item, the length of the history,
is close to zero and appears only in the data table.

### Data

```
 Most customers have all 13 statements, and those with fewer default more often
 ┌ Customers, by number of statements (bars from zero) ──────────────────────┐
 │ ▁ ▁ ▁ ▁ ▁ ▁ ▁ ▁ ▁ ▁ ▁ ▂ █ 84%                                             │
 ├ Default rate in the same buckets, dots with 95% intervals ────────────────┤
 │ ○ ○ ○ ○ ○ ○ ○ ○ ○ ○ ○ ○ ○ 23%                                             │
 └ 1 2 3 4 5 6 7 8 9 10 11 12 13 ────────────────────────────────────────────┘

 Delinquency features have the most gaps
   Average missing: Delinquency 23.4%, Balance 8.7%, Risk 6.6%, Spend 5.5%, Payment 2.1%   [bars]

 About one in four customers defaults here, but only because most of the others were removed
   In the dataset           ████████████░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  25.9%
   With the 20x weight      █░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░   1.7%
```

I chose two aligned charts over a second axis. With two axes, the point where bars and dots cross looks meaningful but
depends only on how the axes were scaled.

### Method

```
 Every modelling choice was fixed before the test data was used
   Download → Convert and check → Split by customer ─┬→ LightGBM ─┬→ Blend and calibrate → One test run
                                 train 321,239       └→ GRU ──────┘   on validation         test 68,837
                                 validation 68,837
 The plan was committed before the test run: docs/PHASE4_PLAN.md
 Checks    no customer in two splits · scaling learned from training only · one test run, enforced by the script
 Limits    one US card issuer · one period · fairness not assessed · reasons aren't causes
 Links     repository · model card · data rules
```

On phones the diagram runs from top to bottom.

## 6. Illustrative customers

Both pages carry this label at the top. It can't be dismissed:

> **Illustrative customers:** generated from aggregate statistics, not real people. These scores are real outputs of the
> models trained on real data; the models' measured accuracy on real customers is on the Performance page.

### Explorer

```
 [label]
 Search ID [ ________ ]  Risk band [All ▾]  Score [0.00]–[1.00]  Model [LightGBM ▾]
 312 of 2,000 illustrative customers match
   ID         Score   Band      Statements   Strongest reason
   ILL-0427   0.83    HIGH      13           Payment ↑
   ILL-1312   0.79    HIGH      13           Delinquency ↑
 ‹ Previous   1–25 of 312   Next ›
```

IDs start with `ILL-`, so a screenshot can't be mistaken for a real customer. On phones, each row becomes a short block.

### Detail and what-if

```
 [label]
 ILL-0427                                LightGBM ● 0.83 HIGH   GRU ■ 0.78 HIGH   Ensemble ◆ 0.82 HIGH

 Why this score                          What if the statements were different?
 Reasons explain the LightGBM score      Apply to  (•) latest statement  ( ) all 13 months
   Payment      ████████ ↑ raises         Payment · P_2       ├────●┊───────┤   0.41   (was 0.46)
   Delinquency  █████ ↑ raises            Delinquency · D_39  ├──●┊─────────┤   0.12
   Balance      ███ ↓ lowers              Balance · B_4       ├─────●───────┤   0.33
                                          … 8 sliders         [ Reset ]
                                                    Before     After
                                          LightGBM ●  0.83 → 0.71  HIGH
                                          GRU ■       0.78 → 0.69  HIGH → MEDIUM
                                          Ensemble ◆  0.82 → 0.70  HIGH
 Feature names are anonymized by American Express; only the group is known.
 Sliders stay inside the range seen in real data, because the models' scores are only meaningful there.

 Statement history   one chart per feature group, up to three features each
 ┌ Payment ─┐ ┌ Delinq. ─┐ ┌ Balance ─┐ ┌ Spend ───┐ ┌ Risk ────┐
```

- **Sliders:** the eight features with the largest SHAP values on test customers: P_2, D_39, B_4, B_3, D_48, R_1, S_3 and
  B_2. The range is the 1st to 99th percentile of the training data. A mark shows the original value.
- **"All 13 months"** moves every month by the same amount and stops at the limits, so the shape of the history is kept.
  "Latest statement" changes only the last month. A customer with fewer statements sees "all 6 statements" instead.
- **Missing values** stay missing until the slider is moved. The label then says "was missing".
- **Reasons update live** with SHAP from the same tree reader that computes the score.
- **Scores can move in steps.** Calibration gives many nearby scores the same probability, so a small change may do nothing.
  The panel also shows each score's percentile among validation customers, which moves smoothly.
- **History charts** scale each feature to its 1st to 99th percentile range, so features in a group can share an axis. The
  lines are ink-coloured, solid, dashed and dotted, with labels.
- **While waiting,** the old numbers stay, marked "updating". If scoring fails or the limit is reached, the panel says so and
  returns to the original scores. It never estimates.

## 7. Local pages

These use the same table, detail and history components, with this label: "Real customers from your own copy of the data.
Local only. Don't publish or share." There is no what-if panel.

```
 Customers                                                     Local only
 Search · band · score range · model · sort         5,000 customers match these filters
   HIGH 952   MEDIUM 483   LOW 3,565                counts describe the filtered customers
 [table, paged by the API]
```

Screenshots for the README use made-up customers.

## 8. How it is built

- **TypeScript, React and Vite**, with CSS variables for all tokens. Tailwind, Recharts, ApexCharts and Framer Motion go.
- **Data:** one script writes one JSON file from `ml/metrics.json`, the SHAP report, the data summary and counts from the
  saved test predictions. The app checks it against a schema when it loads. The file has no value for a single customer.
- **Components:** `Section`, `ChartFrame`, `ModelLegend`, `MetricWithInterval`, `RiskBadge`, `DataTable`.

| Part, compressed | Measured |
| --- | --- |
| React and router | 84 KB |
| Observable Plot | 108 KB |
| Schema check | 6 KB |
| **Left for our own code, of 250 KB** | **52 KB** |

The seven pages load separately, so Overview doesn't pay for the others. Its interval chart is plain SVG, because the link
preview needs the same drawing without a browser. If our own code goes over 52 KB, Observable Plot is loaded only by the
pages that use it, and no feature is cut.

### Live scoring

The site is static, except for one Node function on Vercel that runs the scoring code. The model files stay on the server.

| Measured on a protected Vercel test deployment, 24 December 2026 | Result |
| --- | --- |
| Function folder with 2,000 customers | 39 MB, of 250 MB allowed |
| First answer after a cold start, on four fresh deployments | 1.6 to 1.8 s |
| Later answers | 0.29 to 0.43 s median |

These are times as seen from India, including the way to the function in Washington, D.C. and back.

- The function accepts only an illustrative ID, a scope (`latest` or `all`) and values for the eight sliders. Anything
  unknown or outside the limits is refused.
- Requests are limited per visitor with Vercel's firewall rule, plus a small limit in the function itself.
- The page asks for a score only after the slider rests for 150 ms.
- A test compares the function with Python on 1,000 illustrative customers: every feature to float32 precision, and every
  score within 0.00001.

## 9. Accessibility checks

- Every control works with the keyboard, and focus is always visible in the accent colour.
- Every chart has a text summary and its "Show data" table.
- Score changes are announced to screen readers after the slider stops, not during the movement.
- `prefers-reduced-motion` turns all transitions off, and `prefers-color-scheme` sets the first theme.
- Targets: Lighthouse 90 or higher for performance and accessibility, no sideways page scrolling at 375 px.
