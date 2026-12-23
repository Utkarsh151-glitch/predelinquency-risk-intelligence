// @vitest-environment node
/** The arithmetic of the models on small examples. parity.test.ts covers the trained models. */
import { describe, expect, it } from "vitest";
import { bandOf } from "../src/data/bands";
import { aggregate, toHalf, type History } from "./features";
import { interpolate } from "./scorer";
import { parseTrees, rawScore, shapValues } from "./trees";

/** Three statements of P_2, B_4 and B_30. */
const history: History = { values: Float32Array.of(0.25, 0.1, 0, NaN, 0.2, 0, 0.5, 0.3, 1), days: Int32Array.of(0, 30, 61) };

describe("model inputs", () => {
  it("aggregates by hand", () => {
    const [last, mean, sd, min, max, change] = aggregate(history, 2, 1);
    expect([last, mean, min, max, change]).toEqual([0.5, 0.375, 0.25, 0.5, 0.25]);
    expect(sd).toBeCloseTo(Math.sqrt(0.03125), 7);
    expect([...aggregate(history, 2, 1).slice(12)]).toEqual([2, 2, 3]); // category plus one, distinct values, statements
  });
  it("rounds to half precision, ties to even", () => {
    expect(toHalf(1 + 2 ** -11)).toBe(1);
    expect(toHalf(1 + 3 * 2 ** -11)).toBe(1 + 2 ** -9);
    expect(toHalf(-0.1)).toBeCloseTo(-0.0999755859375, 12);
    expect(toHalf(2 ** -25)).toBe(0);
  });
});

describe("scores", () => {
  it("interpolates like numpy.interp", () => {
    const curve: [number[], number[]] = [[0, 1, 3], [0, 10, 20]];
    expect([-1, 0, 0.5, 1, 2, 3, 9].map((x) => interpolate(x, curve))).toEqual([0, 0, 5, 10, 15, 20, 20]);
  });
  it("puts a score on a cut-off in the higher band", () => {
    expect([0.39, 0.4, 0.69, 0.7].map((p) => bandOf(p, { medium: 0.4, high: 0.7 }))).toEqual(["LOW", "MEDIUM", "MEDIUM", "HIGH"]);
  });

  // x0 <= 0.5 ? (x1 <= 2 ? 1 : 3) : 10, with 40, 20 and 40 customers in the leaves
  const tree = parseTrees(
    "tree\n\nTree=0\nsplit_feature=0 1\nthreshold=0.5 2\ndecision_type=8 8\nleft_child=1 -1\nright_child=-3 -2\n" +
      "leaf_value=1 3 10\nleaf_count=40 20 40\ninternal_count=100 60\nshrinkage=1\n",
  );
  it("walks the tree and sends missing values right", () => {
    expect(rawScore(tree, Float32Array.of(0, 0))).toBe(1);
    expect(rawScore(tree, Float32Array.of(0, NaN))).toBe(3);
    expect(rawScore(tree, Float32Array.of(NaN, 0))).toBe(10);
  });
  it("explains the score exactly", () => {
    // Shapley values by hand. A feature that isn't known follows both branches, weighted by their customers.
    const known = { none: (40 * 1 + 20 * 3 + 40 * 10) / 100, x0: (40 * 1 + 20 * 3) / 60, x1: (60 * 1 + 40 * 10) / 100, both: 1 };
    const first = (known.x0 - known.none + known.both - known.x1) / 2;
    const second = (known.x1 - known.none + known.both - known.x0) / 2;
    const shap = shapValues(tree, Float32Array.of(0, 0));
    expect(shap[0]).toBeCloseTo(first, 12);
    expect(shap[1]).toBeCloseTo(second, 12);
    expect(shap[0]! + shap[1]!).toBeCloseTo(known.both - known.none, 12);
  });
  it("refuses a file that isn't a model", () => expect(() => parseTrees("x\nTree=0\nnothing")).toThrow("Not a LightGBM"));
});
