// @vitest-environment node
/** Checks the published files themselves, so a half-updated folder can't be committed. */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bandOf, BANDS } from "./bands";
import { detailFile, detailSchema, illustrativeId, indexOfId, listSchema, PER_FILE } from "./illustrative";
import { MODEL_IDS } from "./schema";

const FOLDER = "public/data/illustrative";
const read = (name: string) => JSON.parse(readFileSync(`${FOLDER}/${name}`, "utf8")) as unknown;
const list = listSchema.parse(read("list.json"));

describe("the published illustrative customers", () => {
  it("fit the list, one by one", () => {
    const files = readdirSync(FOLDER).filter((name) => name !== "list.json").sort();
    const customers = files.flatMap((name) => detailSchema.parse(read(name)).customers);
    expect(customers).toHaveLength(list.statements.length);
    customers.forEach((customer, i) => {
      expect(customer.id).toBe(illustrativeId(i));
      expect(detailFile(i)).toBe(files[Math.floor(i / PER_FILE)]);
      expect(customer.reasons).toHaveLength(list.groups.length);
      expect(customer.history).toHaveLength(list.features.length);
      expect(customer.history.every((row) => row.length === list.statements[i])).toBe(true);
      const strongest = customer.reasons[Math.abs(list.strongest[i]!) - 1]!;
      expect(Math.abs(strongest)).toBe(Math.max(...customer.reasons.map(Math.abs)));
      expect(Math.sign(strongest)).toBe(Math.sign(list.strongest[i]!));
    });
  });

  it("spread over all risk bands for every model", () => {
    for (const model of MODEL_IDS)
      for (const band of BANDS) {
        const share = list.scores[model].filter((p) => bandOf(p, list.cutoffs) === band).length / list.statements.length;
        expect(share).toBeGreaterThan(0.05);
      }
  });
});

it("reads IDs strictly", () => {
  expect([illustrativeId(0), illustrativeId(1999)]).toEqual(["ILL-0001", "ILL-2000"]);
  expect(["ILL-0001", "ILL-2000", "ILL-1", "0001", "ILL-0001x"].map(indexOfId)).toEqual([0, 1999, -1, -1, -1]);
});
