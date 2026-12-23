import { describe, expect, it } from "vitest";
import metrics from "../../../ml/metrics.json";
import published from "../../public/data/site.json";
import { parseSite } from "./load";
import { MODEL_IDS } from "./schema";
import { atCutoff } from "./thresholds";

const site = parseSite(published);
const CUSTOMERS = 68_837;
const DEFAULTERS = 17_824;

it("tests the split the results describe", () => {
  expect(metrics.customers).toBe(CUSTOMERS);
  expect(Math.round(metrics.default_rate * metrics.customers)).toBe(DEFAULTERS);
  expect(metrics.thresholds.probability).toHaveLength(99);
});

describe.each(MODEL_IDS)("%s at every cut-off", (model) => {
  it.each(metrics.thresholds.probability.map((cutoff, row) => ({ cutoff, row })))("$cutoff", ({ cutoff, row }) => {
    const raw = atCutoff(site, model, cutoff, "raw");
    expect(raw.found + raw.missed + raw.falseAlarms + raw.leftAlone).toBe(CUSTOMERS);
    expect(raw.found + raw.missed).toBe(DEFAULTERS);

    const measured = metrics.thresholds[model];
    expect(raw.found).toBe(measured.defaults_found[row]);
    expect(raw.found + raw.falseAlarms).toBe(measured.flagged[row]);
    expect(raw.precision).toBe(measured.precision[row]);
    expect(raw.recall).toBe(measured.recall[row]);

    const weighted = atCutoff(site, model, cutoff, "weighted");
    expect(weighted.found).toBe(raw.found);
    expect(weighted.missed).toBe(raw.missed);
    expect(weighted.falseAlarms).toBe(20 * raw.falseAlarms);
    expect(weighted.leftAlone).toBe(20 * raw.leftAlone);
    expect(weighted.recall).toBe(raw.recall);
  });
});

it("refuses a cut-off that wasn't measured", () => {
  expect(() => atCutoff(site, "gru", 0.505, "raw")).toThrow("No measured row");
});
