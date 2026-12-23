import { describe, expect, it } from "vitest";
import published from "../../public/data/site.json";
import { calibrationHeading, comparisonHeading, overviewHeading, rankingHeading, recommendation, verdict } from "./headings";
import { parseSite } from "./load";
import type { Site } from "./schema";

const change = (edit: (site: Site) => void) => {
  const site = parseSite(structuredClone(published));
  edit(site);
  return site;
};
const intervals = (ensemble: [number, number], gru: [number, number]) =>
  change((site) => {
    site.differences.ensemble.amex_metric.interval = ensemble;
    site.differences.gru.amex_metric.interval = gru;
  });
const TIE: [number, number] = [-0.01, 0.01];
const BETTER: [number, number] = [0.01, 0.02];
const WORSE: [number, number] = [-0.02, -0.01];

describe("verdict", () => {
  it.each([
    [[-0.1, 0.1], "tie"],
    [[0, 0.1], "tie"],
    [[-0.1, 0], "tie"],
    [[0.001, 0.1], "better"],
    [[-0.1, -0.001], "worse"],
  ] as [[number, number], string][])("%j is a %s", (interval, expected) => expect(verdict(interval)).toBe(expected));
});

describe("model comparison", () => {
  it("follows the measured differences", () => {
    expect(comparisonHeading(intervals(TIE, WORSE))).toBe("The ensemble ties with LightGBM on the main metric, and the GRU is worse");
    expect(comparisonHeading(intervals(BETTER, TIE))).toBe("The ensemble beats LightGBM on the main metric, and the GRU ties with it");
    expect(overviewHeading(intervals(TIE, WORSE))).toBe("A simple blend only ties with the best single model");
    expect(overviewHeading(intervals(TIE, BETTER))).toBe("A simple blend only ties with LightGBM");
    expect(overviewHeading(intervals(WORSE, WORSE))).toBe("A simple blend does worse than the best single model");
  });
  it("recommends what the result supports", () => {
    expect(recommendation(intervals(TIE, WORSE))).toBe(
      "LightGBM: a single model that ties the ensemble on the main metric and explains each score exactly.");
    expect(recommendation(intervals(BETTER, WORSE))).toMatch(/^The ensemble/);
  });
});

describe("ranking", () => {
  const lowest = (low: number) => change((site) => (site.models.gru.roc_auc.interval = [low, 0.99]));
  it.each([
    [0.9, "All three models rank defaulters well above non-defaulters"],
    [0.89, "All three models rank defaulters above non-defaulters"],
    [0.5, "Not every model ranks defaulters better than chance"],
  ])("lowest interval end %d", (low, expected) => expect(rankingHeading(lowest(low))).toBe(expected));
});

describe("calibration", () => {
  const bins = (...rows: [number, number, [number, number]][]) =>
    change((site) => {
      const all = [...site.calibration.lightgbm, ...site.calibration.ensemble];
      all.forEach((bin, i) => {
        const [predicted, observed, interval] = rows[i] ?? [0.5, 0.5, [0.4, 0.6]];
        Object.assign(bin, { predicted, observed, interval });
      });
    });
  it("says it matches only if every bin does", () =>
    expect(calibrationHeading(bins())).toBe("Predicted risk matches what happened"));
  it("says how many bins miss", () => {
    expect(calibrationHeading(bins([0.5, 0.52, [0.51, 0.53]]))).toBe(
      "Predicted risk is within 2.0 points of what happened, but 1 of 20 bins misses");
    expect(calibrationHeading(bins([0.5, 0.52, [0.51, 0.53]], [0.5, 0.54, [0.53, 0.55]]))).toBe(
      "Predicted risk is within 4.0 points of what happened, but 2 of 20 bins miss");
  });
  it("says so when a gap is too large", () =>
    expect(calibrationHeading(bins([0.5, 0.56, [0.4, 0.7]]))).toBe(
      "Predicted risk does not match what happened: the largest gap is 6.0 points"));
  it("ignores empty bins", () => {
    const site = change((s) => Object.assign(s.calibration.lightgbm[4]!, { predicted: null, observed: null, interval: null }));
    expect(calibrationHeading(site)).toContain("of 19 bins");
  });
});
