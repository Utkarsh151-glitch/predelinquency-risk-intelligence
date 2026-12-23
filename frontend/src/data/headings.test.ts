import { describe, expect, it } from "vitest";
import published from "../../public/data/site.json";
import {
  calibrationHeading, calibrationNote, calibrationTitle, closenessHeading, comparisonHeading, otherRankingMetrics, overviewHeading,
  curveTitle, overviewReading, rankingHeading, recommendation, verdict,
} from "./headings";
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

describe("the other statements on the comparison page", () => {
  it("knows that a lower Brier score is better", () => {
    expect(verdict([-0.2, -0.1], true)).toBe("better");
    expect(verdict([0.1, 0.2], true)).toBe("worse");
    expect(verdict([-0.1, 0.1], true)).toBe("tie");
  });
  it("reads the Overview chart by the paired test, not by overlap", () => {
    expect(overviewReading(intervals(TIE, WORSE))).toContain("it shows a tie.");
    expect(overviewReading(intervals(BETTER, WORSE))).toMatch(/overlap\. .* it shows the ensemble ahead\./);
  });
  it("calls a gain small only if it is", () => {
    const other = (value: number, interval: [number, number]) =>
      change((site) => (site.differences.ensemble.pr_auc = { value, interval }));
    expect(otherRankingMetrics(other(0.002, BETTER))).toContain("too small to matter much");
    expect(otherRankingMetrics(other(0.015, BETTER))).not.toContain("too small");
    expect(otherRankingMetrics(other(0, TIE))).toContain("better and tie");
  });
  it("rounds the largest distance up", () => {
    const spread = change((site) => (site.models.gru.pr_auc.value = site.models.ensemble.pr_auc.value - 0.0301));
    expect(closenessHeading(spread)).toBe("The models are within 0.04 of each other on every metric");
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

describe("curve titles", () => {
  it("give the lowest model's result, rounded down", () => {
    const site = change(({ curves }) => {
      curves.gru.tpr[curves.false_positive_rate.indexOf(0.05)] = 0.7199;
      curves.lightgbm.precision[curves.recall.indexOf(0.5)] = 0.85;
    });
    expect(curveTitle(site, "roc")).toContain("at least 71% of defaulters");
    expect(curveTitle(site, "pr")).toContain("at least 85% of those flagged");
  });
});

describe("calibration", () => {
  type Bin = [predicted: number, observed: number, interval: [number, number]];
  const GOOD: Bin = [0.5, 0.5, [0.4, 0.6]];
  const MISS: Bin = [0.5, 0.52, [0.51, 0.53]];
  const FAR: Bin = [0.5, 0.56, [0.4, 0.7]];
  const bins = (lightgbm: Bin[], ensemble: Bin[]) =>
    change((site) => {
      for (const [id, rows] of Object.entries({ lightgbm, ensemble }))
        site.calibration[id as "ensemble"].forEach((bin, i) => {
          const [predicted, observed, interval] = rows[i] ?? GOOD;
          Object.assign(bin, { predicted, observed, interval });
        });
    });
  it.each([
    [[], [], "LightGBM’s predicted risk matches what happened in all 10 bins; the ensemble matches in all 10"],
    [[], [MISS, MISS], "LightGBM’s predicted risk matches what happened in all 10 bins; the ensemble misses 2 of 10"],
    [[MISS], [], "LightGBM’s predicted risk misses what happened in 1 of 10 bins; the ensemble matches in all 10"],
    [[FAR], [FAR], "LightGBM’s predicted risk is off by up to 6.0 percentage points; the ensemble is off by up to 6.0 percentage points"],
  ] as [Bin[], Bin[], string][])("case %#", (lightgbm, ensemble, expected) =>
    expect(calibrationHeading(bins(lightgbm, ensemble))).toBe(expected));
  it("ignores empty bins", () => {
    const site = change((s) => Object.assign(s.calibration.lightgbm[4]!, { predicted: null, observed: null, interval: null }));
    expect(calibrationHeading(site)).toContain("in all 9 bins");
  });
  it("gives both gaps and what chance would do", () => {
    const note = calibrationNote(bins([], [MISS]));
    expect(note).toContain("0.0 percentage points for LightGBM and 2.0 percentage points for the ensemble");
    expect(note).toContain("about 1 of 20 would miss by chance");
  });
});

describe("the title of each reliability diagram", () => {
  it("counts the misses, or gives the gap if it is too large", () => {
    expect(calibrationTitle(change(() => {}), "lightgbm")).toBe("LightGBM: all 10 bins match");
    expect(calibrationTitle(change(() => {}), "ensemble")).toBe("Ensemble: 2 of 10 bins miss");
    const off = change((site) => (site.calibration.lightgbm[5]!.observed = site.calibration.lightgbm[5]!.predicted! + 0.08));
    expect(calibrationTitle(off, "lightgbm")).toBe("LightGBM: off by up to 8.0 percentage points");
  });
});
