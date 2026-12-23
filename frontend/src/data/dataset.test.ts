import { describe, expect, it } from "vitest";
import published from "../../public/data/site.json";
import { historyHeading, missingHeading, sampleHeading } from "./dataset";
import { parseSite } from "./load";
import type { Site } from "./schema";

const change = (edit: (dataset: Site["dataset"]) => void) => {
  const site = parseSite(structuredClone(published));
  edit(site.dataset);
  return site;
};
const site = change(() => {});

describe("historyHeading", () => {
  it("says shorter histories default more often only if every interval is above", () => {
    expect(historyHeading(site)).toBe("Most customers have all 13 statements, and those with fewer default more often");
    const unclear = change((dataset) => (dataset.statements_per_customer[0]!.interval = [0.1, 0.5]));
    expect(historyHeading(unclear)).toContain("doesn’t clearly depend on it");
  });

  it("says most only above half", () => {
    const fewer = change((dataset) => (dataset.statements_per_customer.at(-1)!.customers = dataset.customers * 0.4));
    expect(historyHeading(fewer)).toMatch(/^40% of customers have all 13 statements/);
  });
});

it("names the group with the most missing values", () => {
  expect(missingHeading(site)).toBe("Delinquency features have the most gaps");
  const other = change((dataset) => (dataset.missing_by_group.find((group) => group.name === "Spend")!.average_missing = 0.9));
  expect(missingHeading(other)).toBe("Spend features have the most gaps");
});

it("rounds the default rate to one in so many", () => {
  expect(sampleHeading(site)).toMatch(/^About one in four customers defaults here/);
  expect(sampleHeading(change((dataset) => (dataset.default_rate = 0.05)))).toMatch(/^About one in 20 customers/);
});
