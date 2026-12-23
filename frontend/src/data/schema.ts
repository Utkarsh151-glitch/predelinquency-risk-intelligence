/** The shape of public/data/site.json, written by ml/amex/site_data.py. Unknown fields are refused, not ignored. */
import * as z from "zod/mini";

export const MODEL_IDS = ["lightgbm", "gru", "ensemble"] as const;
export type ModelId = (typeof MODEL_IDS)[number];

const count = z.int().check(z.nonnegative());
const share = z.number().check(z.gte(0), z.lte(1));
const text = z.string().check(z.minLength(1));
const interval = z.tuple([z.number(), z.number()]).check(z.refine(([low, high]) => low <= high, "interval is reversed"));

const estimate = z.strictObject({ value: z.number(), interval });
const shared = {
  amex_metric: estimate,
  normalized_gini: estimate,
  top4_capture: estimate,
  roc_auc: estimate,
  pr_auc: estimate,
  precision_top_4pct: estimate,
  recall_top_4pct: estimate,
  precision_top_10pct: estimate,
  recall_top_10pct: estimate,
};

const curve = z.strictObject({
  tpr: z.array(share),
  precision: z.array(share),
  top: z.array(z.strictObject({ share, precision: share, recall: share, false_positive_rate: share })),
});

const confusion = z.strictObject({
  tp: z.array(count),
  fp: z.array(count),
  fn: z.array(count),
  tn: z.array(count),
  flagged_share: z.array(share),
  precision: z.array(z.nullable(share)),
  recall: z.array(share),
});
const modelThresholds = z.strictObject({ raw: confusion, weighted: confusion });

const bin = z.strictObject({
  from: share,
  to: share,
  customers: count,
  predicted: z.nullable(share),
  observed: z.nullable(share),
  interval: z.nullable(interval),
});
const bins = z.array(bin).check(z.length(10));

const importance = { name: text, mean_abs_shap: z.number().check(z.nonnegative()) };

export const siteSchema = z
  .strictObject({
    schema_version: z.literal(1),
    evaluation: z.strictObject({
      evaluated_on: z.iso.date(),
      code_commit: z.string().check(z.regex(/^[0-9a-f]{40}$/)),
      customers: count,
      defaults: count,
      default_rate: share,
      gru_weight: share,
      bootstrap_repeats: count,
      probability_note: text,
    }),
    models: z.strictObject({
      lightgbm: z.strictObject({ ...shared, brier_uncalibrated: estimate, brier_calibrated: estimate }),
      gru: z.strictObject({ ...shared, brier_uncalibrated: estimate }),
      ensemble: z.strictObject({ ...shared, brier_calibrated: estimate }),
    }),
    differences: z.strictObject({
      ensemble: z.strictObject({ ...shared, brier_calibrated: estimate }),
      gru: z.strictObject({ ...shared, brier_uncalibrated: estimate }),
    }),
    curves: z.strictObject({
      false_positive_rate: z.array(share),
      recall: z.array(share),
      lightgbm: curve,
      gru: curve,
      ensemble: curve,
    }),
    thresholds: z.strictObject({
      probability: z.array(share),
      weight: count,
      lightgbm: modelThresholds,
      gru: modelThresholds,
      ensemble: modelThresholds,
    }),
    calibration: z.strictObject({ lightgbm: bins, ensemble: bins }),
    drivers: z.strictObject({
      customers: count,
      unit: text,
      groups: z.array(z.strictObject({ ...importance, top: z.array(z.strictObject(importance)) })),
    }),
    dataset: z.strictObject({
      customers: count,
      statements: count,
      first: z.iso.date(),
      last: z.iso.date(),
      defaults: count,
      non_defaults: count,
      default_rate: share,
      weighted_default_rate: share,
      features: count,
      numeric_features: count,
      splits: z.strictObject({ train: count, val: count, test: count }),
      statements_per_customer: z.array(
        z.strictObject({ statements: count, customers: count, default_rate: share, interval }),
      ),
      missing_by_group: z.array(
        z.strictObject({ name: text, features: count, average_missing: share, over_half_missing: count }),
      ),
    }),
  })
  .check(
    // The parts must agree with each other, so a half-updated file is refused as well.
    z.superRefine((site, ctx) => {
      const { customers, defaults } = site.evaluation;
      const fail = (message: string, ...path: string[]) => ctx.addIssue({ code: "custom", message, path });
      for (const id of MODEL_IDS) {
        if (site.curves[id].tpr.length !== site.curves.false_positive_rate.length)
          fail("ROC curve and its axis have different lengths", "curves", id);
        if (site.curves[id].precision.length !== site.curves.recall.length)
          fail("precision-recall curve and its axis have different lengths", "curves", id);
        for (const [kind, weight] of [["raw", 1], ["weighted", site.thresholds.weight]] as const) {
          const table = site.thresholds[id][kind];
          const total = defaults + (customers - defaults) * weight;
          const complete = Object.values(table).every((column) => column.length === site.thresholds.probability.length);
          if (!complete) fail("a column has the wrong length", "thresholds", id, kind);
          else if (table.tp.some((tp, i) => tp + table.fp[i]! + table.fn[i]! + table.tn[i]! !== total))
            fail("the four counts don't add up to all customers", "thresholds", id, kind);
        }
      }
      for (const id of ["lightgbm", "ensemble"] as const)
        if (site.calibration[id].reduce((sum, b) => sum + b.customers, 0) !== customers)
          fail("the bins don't add up to all customers", "calibration", id);
      if (site.dataset.splits.test !== customers) fail("doesn't match the evaluated customers", "dataset", "splits", "test");
    }),
  );

export type Site = z.infer<typeof siteSchema>;
export type Estimate = z.infer<typeof estimate>;
export type CalibrationBin = z.infer<typeof bin>;
