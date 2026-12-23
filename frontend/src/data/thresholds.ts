import type { ModelId, Site } from "./schema";

/** "raw" counts every customer once. "weighted" counts each non-defaulter 20 times, as the AmEx metric does. */
export type Counting = "raw" | "weighted";

export interface CutoffResult {
  found: number;
  missed: number;
  falseAlarms: number;
  leftAlone: number;
  flaggedShare: number;
  /** Null if nobody is flagged. */
  precision: number | null;
  recall: number;
}

/** Looks up the measured row for a cut-off. There are no values between rows, so nothing is ever interpolated. */
export function atCutoff({ thresholds }: Site, model: ModelId, cutoff: number, counting: Counting): CutoffResult {
  const row = thresholds.probability.findIndex((p) => Math.abs(p - cutoff) < 1e-6);
  if (row < 0) throw new Error(`No measured row for a cut-off of ${cutoff}`);
  const table = thresholds[model][counting];
  return {
    found: table.tp[row]!,
    missed: table.fn[row]!,
    falseAlarms: table.fp[row]!,
    leftAlone: table.tn[row]!,
    flaggedShare: table.flagged_share[row]!,
    precision: table.precision[row]!,
    recall: table.recall[row]!,
  };
}
