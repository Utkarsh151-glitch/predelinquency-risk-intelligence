// @vitest-environment node
/**
 * Compares this code with Python on 1,000 illustrative customers. It needs the private scoring package. Without it the
 * test is skipped, except where SCORING_PACKAGE says that it should be there.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { beforeAll, describe, expect, it } from "vitest";
import { PACKAGE_DIR, WASM_FILE } from "./location";
import { customerId, hasPackage, loadPackage, type Package } from "./package";
import { MODELS } from "./scorer";

const CUSTOMERS = 1000;
const TOLERANCE = 1e-5;
const expected = (name: string) => {
  const bytes = gunzipSync(readFileSync(join(PACKAGE_DIR, "parity", `${name}.gz`)));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer;
};
/** Counts values that aren't identical. NaN equals NaN, because both mean missing. */
const differing = (actual: Float32Array, wanted: Float32Array) => {
  let count = 0;
  for (let i = 0; i < actual.length; i++) if (!(actual[i] === wanted[i] || (actual[i]! !== actual[i] && wanted[i]! !== wanted[i]))) count++;
  return count;
};

describe.skipIf(!process.env.SCORING_PACKAGE && !hasPackage(PACKAGE_DIR))("TypeScript scoring against Python", () => {
  let scoring: Package;
  beforeAll(async () => {
    scoring = await loadPackage(PACKAGE_DIR, WASM_FILE);
  }, 30_000);
  const history = (i: number) => scoring.customer(customerId(i))!;

  it("builds identical model inputs, to float32 precision", () => {
    const [features, x, codes] = [new Float32Array(expected("features.f32")), new Float32Array(expected("x.f32")), new Int32Array(expected("c.i32"))];
    let [checked, featuresOff, sequenceOff, codesOff] = [0, 0, 0, 0];
    for (let i = 0; i < CUSTOMERS; i++) {
      const input = scoring.scorer.inputs(history(i));
      const part = <T extends Float32Array | Int32Array>(all: T, size: number) => all.subarray(i * size, (i + 1) * size) as T;
      featuresOff += differing(input.features, part(features, input.features.length));
      sequenceOff += differing(input.x, part(x, input.x.length));
      part(codes, input.codes.length).forEach((code, j) => (codesOff += Number(input.codes[j]) === code ? 0 : 1));
      checked += input.features.length + input.x.length + input.codes.length;
    }
    expect(checked).toBe(features.length + x.length + codes.length);
    expect({ featuresOff, sequenceOff, codesOff }).toEqual({ featuresOff: 0, sequenceOff: 0, codesOff: 0 });
  }, 60_000);

  it("gives every score and reason within 0.00001", async () => {
    const [scores, reasons] = [new Float64Array(expected("scores.f64")), new Float64Array(expected("reasons.f64"))];
    const groups = scoring.scorer.meta.group_names.length;
    const largest: Record<string, number> = { lightgbm: 0, gru: 0, ensemble: 0, reasons: 0 };
    const keep = (name: string, gap: number) => (largest[name] = gap <= largest[name]! ? largest[name]! : gap); // keeps NaN
    expect(scores).toHaveLength(CUSTOMERS * MODELS.length);
    for (let i = 0; i < CUSTOMERS; i++) {
      const result = await scoring.scorer.score(history(i));
      MODELS.forEach((model, j) => keep(model, Math.abs(result.scores[model].probability - scores[i * MODELS.length + j]!)));
      result.reasons.forEach((value, j) => keep("reasons", Math.abs(value - reasons[i * groups + j]!)));
    }
    process.stdout.write(`Largest differences from Python: ${JSON.stringify(largest)}\n`);
    for (const gap of Object.values(largest)) expect(gap).toBeLessThan(TOLERANCE);
  }, 120_000);
});
