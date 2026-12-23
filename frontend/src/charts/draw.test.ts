import { expect, it } from "vitest";
import published from "../../public/data/site.json";
import { parseSite } from "../data/load";
import { MODEL_IDS } from "../data/schema";
import { rocCurvesOverlap, rocPoints } from "./draw";

const site = () => parseSite(structuredClone(published));

it("draws the ROC curve through the measured points, always rising", () => {
  for (const id of MODEL_IDS) {
    const points = rocPoints(site(), id);
    expect(points).toHaveLength(site().curves[id].tpr.length + 3);
    points.slice(1).forEach((point, i) => expect(point.y).toBeGreaterThanOrEqual(points[i]!.y));
  }
});

it("claims that the curves overlap only if they do", () => {
  const changed = site();
  changed.curves.gru.tpr = changed.curves.gru.tpr.map((y) => y * 0.95);
  expect(rocCurvesOverlap(changed)).toBe(false);
  expect(rocCurvesOverlap(site())).toBe(true);
});
