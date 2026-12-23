/** Every heading that states a result is chosen here, by the rules in docs/UI_DESIGN.md, so none can contradict the data. */
import { decimal, signed } from "./format";
import { largestSpread } from "./metrics";
import { MODEL_IDS, type CalibrationBin, type Site } from "./schema";

export type Verdict = "tie" | "better" | "worse";

/** A tie means the interval of the difference contains zero. */
export function verdict([low, high]: readonly [number, number], lowerIsBetter = false): Verdict {
  if (low <= 0 && high >= 0) return "tie";
  return low > 0 !== lowerIsBetter ? "better" : "worse";
}

const mainVerdicts = ({ differences }: Site) => ({
  ensemble: verdict(differences.ensemble.amex_metric.interval),
  gru: verdict(differences.gru.amex_metric.interval),
});

export function overviewHeading(site: Site): string {
  const { ensemble, gru } = mainVerdicts(site);
  const rival = gru === "better" ? "LightGBM" : "the best single model";
  if (ensemble === "tie") return `A simple blend only ties with ${rival}`;
  return ensemble === "better" ? `A simple blend beats ${rival}` : `A simple blend does worse than ${rival}`;
}

export function comparisonHeading(site: Site): string {
  const { ensemble, gru } = mainVerdicts(site);
  const first = { tie: "ties with LightGBM", better: "beats LightGBM", worse: "does worse than LightGBM" }[ensemble];
  const second = { tie: "the GRU ties as well", better: "the GRU is better", worse: "the GRU is worse" }[gru];
  const tail = ensemble !== "tie" && gru === "tie" ? "the GRU ties with it" : second;
  return `The ensemble ${first} on the main metric, and ${tail}`;
}

/** The sentence under the Overview's chart. Overlapping intervals alone don't show a tie, so it points to the paired test. */
export function overviewReading(site: Site): string {
  const { ensemble, lightgbm } = site.models;
  const overlap =
    ensemble.amex_metric.interval[0] <= lightgbm.amex_metric.interval[1] &&
    lightgbm.amex_metric.interval[0] <= ensemble.amex_metric.interval[1];
  const result = {
    tie: "shows a tie",
    better: "shows the ensemble ahead",
    worse: "shows the ensemble behind",
  }[mainVerdicts(site).ensemble];
  return (
    `The intervals of the ensemble and LightGBM ${overlap ? "overlap" : "don’t overlap"}. ` +
    `The proper test measures their difference on the same resampled customers, and it ${result}.`
  );
}

const SMALL_GAIN = 0.005;

/** What the other two ranking metrics say about the ensemble, next to its result on the main metric. */
export function otherRankingMetrics({ differences }: Site): string {
  const { roc_auc: roc, pr_auc: pr } = differences.ensemble;
  const verdicts = [verdict(roc.interval), verdict(pr.interval)];
  const gaps = `ROC-AUC (${signed(roc.value)}) and PR-AUC (${signed(pr.value)})`;
  if (verdicts.every((v) => v === "better")) {
    const small = Math.max(roc.value, pr.value) < SMALL_GAIN;
    return `The ensemble is ahead on ${gaps}. That is more than chance${small ? ", but too small to matter much in practice" : ""}.`;
  }
  return `On ${gaps}, the ensemble’s results against LightGBM are: ${verdicts.join(" and ")}.`;
}

/** Rounded up, so the statement is always true. */
export function closenessHeading(site: Site): string {
  const limit = Math.ceil(largestSpread(site) * 100 - 1e-9) / 100;
  return `The models are within ${decimal(limit, 2)} of each other on every metric`;
}

export function recommendation(site: Site): string {
  const { ensemble } = mainVerdicts(site);
  if (ensemble === "better") return "The ensemble: it ranks customers better than LightGBM alone on the main metric.";
  const relation = ensemble === "tie" ? "ties" : "beats";
  return `LightGBM: a single model that ${relation} the ensemble on the main metric and explains each score exactly.`;
}

const WELL_ABOVE = 0.9;
const CHANCE = 0.5;

export function rankingHeading({ models }: Site): string {
  const lowest = Math.min(...MODEL_IDS.map((id) => models[id].roc_auc.interval[0]));
  if (lowest >= WELL_ABOVE) return "All three models rank defaulters well above non-defaulters";
  if (lowest > CHANCE) return "All three models rank defaulters above non-defaulters";
  return "Not every model ranks defaulters better than chance";
}

/** Titles of the two curves. Each number is the lowest of the three models, rounded down, so it holds for all of them. */
export function curveTitle({ curves }: Site, curve: "roc" | "pr"): string {
  const [axis, height, at] =
    curve === "roc" ? ([curves.false_positive_rate, "tpr", 0.05] as const) : ([curves.recall, "precision", 0.5] as const);
  const point = axis.findIndex((x) => Math.abs(x - at) < 1e-6);
  if (point < 0) throw new Error(`The ${curve} curve has no measured point at ${at}`);
  const lowest = Math.floor(Math.min(...MODEL_IDS.map((id) => curves[id][height][point]!)) * 100 + 1e-9);
  return curve === "roc"
    ? `ROC: at 5% false alarms, every model finds at least ${lowest}% of defaulters`
    : `Precision-recall: with half of all defaulters found, at least ${lowest}% of those flagged really defaulted`;
}

const LARGEST_ALLOWED_GAP = 0.05;
export type CalibratedModel = keyof Site["calibration"];

export function calibrationSummary({ calibration }: Site, model: CalibratedModel) {
  let largestGap = 0;
  let bins = 0;
  let missed = 0;
  for (const bin of calibration[model]) {
    if (!hasCustomers(bin)) continue;
    bins += 1;
    largestGap = Math.max(largestGap, Math.abs(bin.predicted - bin.observed));
    if (misses(bin)) missed += 1;
  }
  return { largestGap, bins, missed };
}

type FilledBin = { [Key in keyof CalibrationBin]: NonNullable<CalibrationBin[Key]> };
export const hasCustomers = (bin: CalibrationBin): bin is FilledBin =>
  bin.predicted !== null && bin.observed !== null && bin.interval !== null;

/** A bin misses if the interval of the observed rate doesn't contain the predicted risk. */
export const misses = ({ predicted, interval }: FilledBin) => predicted < interval[0] || predicted > interval[1];

const percentagePoints = (gap: number) => `${decimal(gap * 100, 1)} percentage points`;

/** Each model gets its own verdict from the same rule, so one can't hide the other. */
export function calibrationHeading(site: Site): string {
  const lightgbm = calibrationSummary(site, "lightgbm");
  const ensemble = calibrationSummary(site, "ensemble");
  const first =
    lightgbm.largestGap > LARGEST_ALLOWED_GAP
      ? `LightGBM’s predicted risk is off by up to ${percentagePoints(lightgbm.largestGap)}`
      : lightgbm.missed > 0
        ? `LightGBM’s predicted risk misses what happened in ${lightgbm.missed} of ${lightgbm.bins} bins`
        : `LightGBM’s predicted risk matches what happened in all ${lightgbm.bins} bins`;
  const second =
    ensemble.largestGap > LARGEST_ALLOWED_GAP
      ? `is off by up to ${percentagePoints(ensemble.largestGap)}`
      : ensemble.missed > 0
        ? `misses ${ensemble.missed} of ${ensemble.bins}`
        : `matches in all ${ensemble.bins}`;
  return `${first}; the ensemble ${second}`;
}

/** Shown with the heading: how large the gaps are, and how many misses chance alone would cause. */
export function calibrationNote(site: Site): string {
  const lightgbm = calibrationSummary(site, "lightgbm");
  const ensemble = calibrationSummary(site, "ensemble");
  const bins = lightgbm.bins + ensemble.bins;
  const expected = Math.round(bins * 0.05);
  return (
    `The largest gap is ${percentagePoints(lightgbm.largestGap)} for LightGBM and ${percentagePoints(ensemble.largestGap)} ` +
    `for the ensemble. A bin misses when its 95% interval doesn’t contain the predicted risk. Even with perfect calibration, ` +
    `about ${expected} of ${bins} would miss by chance.`
  );
}

/** The title of one model's reliability diagram, by the same rule as the page heading. */
export function calibrationTitle(site: Site, model: CalibratedModel): string {
  const { largestGap, bins, missed } = calibrationSummary(site, model);
  const name = model === "lightgbm" ? "LightGBM" : "Ensemble";
  if (largestGap > LARGEST_ALLOWED_GAP) return `${name}: off by up to ${percentagePoints(largestGap)}`;
  return missed > 0 ? `${name}: ${missed} of ${bins} bins miss` : `${name}: all ${bins} bins match`;
}
