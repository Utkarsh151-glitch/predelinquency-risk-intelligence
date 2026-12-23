import { expect, it } from "vitest";
import { niceAxis } from "./scale";

it("covers the values with round steps", () => {
  expect(niceAxis([0.7843, 0.8026])).toEqual({ domain: [0.78, 0.805], ticks: [0.78, 0.785, 0.79, 0.795, 0.8, 0.805], digits: 3 });
  expect(niceAxis([-0.008, 0.0037])).toEqual({ domain: [-0.01, 0.005], ticks: [-0.01, -0.005, 0, 0.005], digits: 3 });
  expect(niceAxis([0, 100]).ticks).toEqual([0, 20, 40, 60, 80, 100]);
});
it("handles a single value", () => {
  const { domain } = niceAxis([0.5]);
  expect(domain[0]).toBeLessThanOrEqual(0.5);
  expect(domain[1]).toBeGreaterThanOrEqual(0.5);
});
