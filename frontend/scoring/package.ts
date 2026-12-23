/** Reads the private scoring package that ml/amex/serving_export.py writes. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-web/wasm";
import type { History } from "./features";
import { Scorer, type Meta } from "./scorer";
import { parseTrees } from "./trees";

const PREFIX = "ILL-";
export const customerId = (index: number) => `${PREFIX}${String(index + 1).padStart(4, "0")}`;

export interface Package {
  scorer: Scorer;
  /** A copy of the customer's statements, or null if there is no such customer. */
  customer(id: string): History | null;
}

const buffer = (path: string) => {
  const bytes = readFileSync(path);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer;
};

export const hasPackage = (folder: string) => existsSync(join(folder, "meta.json"));

export async function loadPackage(folder: string, wasm: string): Promise<Package> {
  const meta = JSON.parse(readFileSync(join(folder, "meta.json"), "utf8")) as Meta;
  ort.env.wasm.numThreads = 1; // one small model per request, so threads would only cost start-up time
  ort.env.wasm.wasmBinary = buffer(wasm);
  const gru = [];
  for (const file of ["gru0.onnx", "gru1.onnx"]) gru.push(await ort.InferenceSession.create(new Uint8Array(buffer(join(folder, file)))));

  const values = new Float32Array(buffer(join(folder, "statements.f32")));
  const days = new Int32Array(buffer(join(folder, "days.i32")));
  const width = meta.numeric.length + meta.categorical.length;
  const starts = [0];
  for (const count of meta.counts) starts.push(starts.at(-1)! + count);
  if (starts.at(-1) !== days.length || values.length !== days.length * width) throw new Error("The scoring package is incomplete");
  const rows = new Map(meta.counts.map((_, i) => [customerId(i), [starts[i]!, starts[i + 1]!] as const]));

  return {
    scorer: new Scorer(meta, parseTrees(readFileSync(join(folder, "lgbm.txt"), "utf8")), gru),
    customer(id) {
      const range = rows.get(id);
      if (!range) return null;
      return { values: values.slice(range[0] * width, range[1] * width), days: days.slice(...range) };
    },
  };
}
