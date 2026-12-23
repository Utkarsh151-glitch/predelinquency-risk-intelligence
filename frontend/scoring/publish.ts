/**
 * Scores the illustrative customers with the function's own code and writes what the public pages show.
 * Run with `npm run illustrative`, after `python -m ml.amex.serving_export`.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bandOf } from "../src/data/bands";
import {
  detailFile, detailSchema, illustrativeId, listSchema, PER_FILE, type IllustrativeDetail, type IllustrativeList,
} from "../src/data/illustrative";
import { PACKAGE_DIR, WASM_FILE } from "./location";
import { loadPackage } from "./package";
import { MODELS } from "./scorer";

const round = (value: number, digits: number) => Number(value.toFixed(digits));

export async function publish(folder: string) {
  const { scorer, customer } = await loadPackage(PACKAGE_DIR, WASM_FILE);
  const { meta } = scorer;
  const list: IllustrativeList = {
    schema_version: 1, cutoffs: meta.cutoffs, groups: meta.group_names, features: meta.features, sliders: meta.sliders,
    statements: meta.counts, strongest: [], scores: { lightgbm: [], gru: [], ensemble: [] },
  };
  const width = meta.numeric.length + meta.categorical.length;
  const columns = meta.features.map((feature) => meta.numeric.indexOf(feature.name));
  const details: IllustrativeDetail[] = [];

  for (let i = 0; i < meta.counts.length; i++) {
    const history = customer(illustrativeId(i))!;
    const { scores, reasons } = await scorer.score(history);
    for (const model of MODELS) {
      const probability = round(scores[model].probability, 6);
      if (bandOf(probability, meta.cutoffs) !== scores[model].band) throw new Error("Rounding moved a customer to another band");
      list.scores[model].push(probability);
    }
    const top = reasons.reduce((best, value, j) => (Math.abs(value) > Math.abs(reasons[best]!) ? j : best), 0);
    list.strongest.push(reasons[top]! > 0 ? top + 1 : -(top + 1));
    details.push({
      id: illustrativeId(i),
      percentiles: MODELS.map((model) => round(scores[model].percentile, 4)) as [number, number, number],
      reasons: reasons.map((value) => round(value, 4)),
      history: columns.map((column) => Array.from(history.days, (_, row) => {
        const value = history.values[row * width + column]!;
        return Number.isNaN(value) ? null : round(value, 4);
      })),
    });
  }

  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "list.json"), `${JSON.stringify(listSchema.parse(list))}\n`);
  for (let i = 0; i < details.length; i += PER_FILE)
    writeFileSync(join(folder, detailFile(i)), `${JSON.stringify(detailSchema.parse({ customers: details.slice(i, i + PER_FILE) }))}\n`);
  console.log(`Wrote ${details.length} illustrative customers to ${folder}`);
}
