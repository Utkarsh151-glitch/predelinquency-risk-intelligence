/** Every heading that states a result is chosen here, by the rules in docs/UI_DESIGN.md, so none can contradict the data. */
import { decimal } from "./format";
import { MODEL_IDS, type Site } from "./schema";

export type Verdict = "tie" | "better" | "worse";

/** For metrics where higher is better. A tie means the interval of the difference contains zero. */
export function verdict([low, high]: readonly [number, number]): Verdict {
  if (low <= 0 && high >= 0) return "tie";
  return low > 0 ? "better" : "worse";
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

const LARGEST_ALLOWED_GAP = 0.05;

export function calibrationSummary({ calibration }: Site) {
  let largestGap = 0;
  let bins = 0;
  let missed = 0;
  for (const { predicted, observed, interval } of [...calibration.lightgbm, ...calibration.ensemble]) {
    if (predicted === null || observed === null || interval === null) continue; // no customers in this bin
    bins += 1;
    largestGap = Math.max(largestGap, Math.abs(predicted - observed));
    if (predicted < interval[0] || predicted > interval[1]) missed += 1;
  }
  return { largestGap, bins, missed };
}

export function calibrationHeading(site: Site): string {
  const { largestGap, bins, missed } = calibrationSummary(site);
  const points = decimal(largestGap * 100, 1);
  if (largestGap > LARGEST_ALLOWED_GAP)
    return `Predicted risk does not match what happened: the largest gap is ${points} points`;
  if (missed === 0) return "Predicted risk matches what happened";
  return `Predicted risk is within ${points} points of what happened, but ${missed} of ${bins} bins ${missed === 1 ? "misses" : "miss"}`;
}
