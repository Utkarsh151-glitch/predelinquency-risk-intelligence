import { describe, expect, it } from "vitest";
import published from "../../public/data/site.json";
import { featureBars, groupBars, groupsHeading, times, topFeatureHeading } from "./drivers";
import { parseSite } from "./load";
import type { Site } from "./schema";

const change = (edit: (drivers: Site["drivers"]) => void) => {
  const site = parseSite(structuredClone(published));
  edit(site.drivers);
  return site;
};
const site = change(() => {});

describe("times", () => {
  it.each([
    [2, "two times"], [4.7, "almost five times"], [4.65, "almost five times"], [4.6, "more than four times"],
    [5.01, "more than five times"], [14.9, "almost 15 times"],
  ])("%d is %s", (ratio, words) => expect(times(ratio)).toBe(words));
});

describe("groupsHeading", () => {
  it("names the fewest groups that carry at least 75% of the total", () => {
    expect(groupsHeading(site)).toBe("Balance, delinquency and payment features carry most of the weight");
    const one = change((drivers) => drivers.groups.forEach((group, i) => (group.mean_abs_shap = i === 2 ? 10 : 0.1)));
    expect(groupsHeading(one)).toBe(`${one.drivers.groups[2]!.name} features carry most of the weight`);
  });
});

describe("topFeatureHeading", () => {
  it("compares the two most important features", () => {
    expect(topFeatureHeading(site)).toBe("One feature, P_2, counts almost five times as much as the next");
    const close = change((drivers) => drivers.groups.forEach((group) => group.top.forEach((feature) => {
      if (feature.name === "P_2") feature.mean_abs_shap = 0.19;
    })));
    expect(topFeatureHeading(close)).toBe("No single feature stands out: P_2 is only just ahead of D_39");
  });
});

it("keeps every measured feature, and leaves out only the length of the history", () => {
  expect(featureBars(site)).toHaveLength(site.drivers.groups.flatMap((group) => group.top).length);
  expect(featureBars(site)[0]).toMatchObject({ name: "Payment · P_2", strong: true, apart: false });
  expect(site.drivers.groups.map((group) => group.name).filter((name) => !groupBars(site).some((bar) => bar.name === name)))
    .toEqual(["Statement history"]);
});
