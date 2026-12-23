import { afterEach, describe, expect, it, vi } from "vitest";
import published from "../../public/data/site.json";
import metrics from "../../../ml/metrics.json";
import { loadSite, parseSite, SiteDataError } from "./load";
import { MODEL_IDS } from "./schema";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const copy = () => structuredClone(published) as Loose;
const problems = (data: unknown) => {
  try {
    parseSite(data);
  } catch (error) {
    return (error as SiteDataError).problems.join("\n");
  }
  return "";
};

afterEach(() => vi.unstubAllGlobals());

describe("the published data file", () => {
  it("passes the schema", () => expect(problems(published)).toBe(""));

  it("repeats ml/metrics.json exactly", () => {
    const site = parseSite(published);
    expect(site.evaluation.customers).toBe(metrics.customers);
    expect(site.evaluation.code_commit).toBe(metrics.code_commit);
    for (const id of MODEL_IDS) {
      const { metrics: values, intervals_95: intervals } = metrics.models[id];
      for (const [name, value] of Object.entries(values))
        expect(site.models[id][name as "roc_auc"]).toEqual({ value, interval: intervals[name as "roc_auc"] });
      expect(site.models[id]).toHaveProperty("amex_metric");
      expect(Object.keys(site.models[id])).toHaveLength(Object.keys(values).length);
      expect(site.curves[id].tpr).toEqual(metrics.curves[id].tpr);
      expect(site.thresholds[id].raw.tp).toEqual(metrics.thresholds[id].defaults_found);
      expect(site.thresholds[id].raw.precision).toEqual(metrics.thresholds[id].precision);
    }
    for (const id of ["ensemble", "gru"] as const)
      expect(site.differences[id].amex_metric).toEqual({
        value: metrics.differences[`${id}_minus_lightgbm`].amex_metric.observed,
        interval: metrics.differences[`${id}_minus_lightgbm`].amex_metric.interval_95,
      });
  });
});

describe("a bad data file is refused", () => {
  it.each([
    ["a missing number", (d: Loose) => delete d.models.gru.roc_auc, "models.gru.roc_auc"],
    ["a number as text", (d: Loose) => (d.models.gru.roc_auc.value = "0.96"), "models.gru.roc_auc.value"],
    ["an unknown field", (d: Loose) => (d.customer_scores = [0.1]), "customer_scores"],
    ["a rate over 1", (d: Loose) => (d.dataset.default_rate = 25.9), "dataset.default_rate"],
    ["counts that don't add up", (d: Loose) => (d.thresholds.gru.raw.tp[3] += 1), "thresholds.gru.raw"],
    ["bins that lose customers", (d: Loose) => (d.calibration.ensemble[0].customers -= 1), "calibration.ensemble"],
    ["a reversed interval", (d: Loose) => d.models.gru.roc_auc.interval.reverse(), "models.gru.roc_auc.interval"],
  ])("%s", (_, damage, expected) => {
    const data = copy();
    damage(data);
    expect(problems(data)).toContain(expected);
  });
});

describe("loading", () => {
  const respond = (body: string, status = 200) => vi.stubGlobal("fetch", async () => new Response(body, { status }));

  it("returns the checked data", async () => {
    respond(JSON.stringify(published));
    expect((await loadSite()).evaluation.customers).toBe(metrics.customers);
  });
  it("explains a missing file", async () => {
    respond("", 404);
    await expect(loadSite()).rejects.toThrow("error 404");
  });
  it("explains a file that isn't JSON", async () => {
    respond("<!doctype html>");
    await expect(loadSite()).rejects.toThrow("isn’t valid JSON");
  });
});
