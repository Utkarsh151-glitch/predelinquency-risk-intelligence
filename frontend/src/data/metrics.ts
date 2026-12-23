import { decimal, percent } from "./format";
import { MODEL_IDS, type Estimate, type ModelId, type Site } from "./schema";

export type MetricKey = keyof Site["models"]["lightgbm"] | keyof Site["models"]["ensemble"];

export interface Metric {
  key: MetricKey;
  label: string;
  format: (value: number) => string;
  /** Axis labels, given the number of decimals the axis step needs. */
  tick?: (value: number, digits: number) => string;
  lowerIsBetter?: boolean;
}

const share = {
  format: (value: number) => percent(value),
  tick: (value: number, digits: number) => percent(value, Math.max(0, digits - 2)),
};
const score = { format: (value: number) => decimal(value, 4) };

/** In the order of the model card. */
export const METRICS: Metric[] = [
  { key: "amex_metric", label: "Weighted AmEx metric", ...score },
  { key: "normalized_gini", label: "Gini part", ...score },
  { key: "top4_capture", label: "Top-4% capture part", ...score },
  { key: "roc_auc", label: "ROC-AUC", ...score },
  { key: "pr_auc", label: "PR-AUC", ...score },
  { key: "precision_top_4pct", label: "Precision, riskiest 4%", ...share },
  { key: "recall_top_4pct", label: "Recall, riskiest 4%", ...share },
  { key: "precision_top_10pct", label: "Precision, riskiest 10%", ...share },
  { key: "recall_top_10pct", label: "Recall, riskiest 10%", ...share },
  { key: "brier_uncalibrated", label: "Brier score, uncalibrated", ...score, lowerIsBetter: true },
  { key: "brier_calibrated", label: "Brier score, calibrated", ...score, lowerIsBetter: true },
];

/** Not every model has every metric: the ensemble has no uncalibrated Brier score, for example. */
export const estimateOf = (site: Site, model: ModelId, key: MetricKey) =>
  (site.models[model] as Partial<Record<MetricKey, Estimate>>)[key];

export const differenceOf = (site: Site, model: "ensemble" | "gru", key: MetricKey) =>
  (site.differences[model] as Partial<Record<MetricKey, Estimate>>)[key];

/** The largest distance between two models on any metric. */
export function largestSpread(site: Site): number {
  return Math.max(
    ...METRICS.map(({ key }) => {
      const values = MODEL_IDS.flatMap((id) => estimateOf(site, id, key)?.value ?? []);
      return Math.max(...values) - Math.min(...values);
    }),
  );
}
