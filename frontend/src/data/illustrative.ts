/** The shape of public/data/illustrative/*.json, written by scoring/publish.ts. Generated customers, not real people. */
import * as z from "zod/mini";
import { MODEL_IDS } from "./schema";

/** Customers per detail file. A page loads one file and not all of them. */
export const PER_FILE = 50;
export const MONTHS = 13;

const share = z.number().check(z.gte(0), z.lte(1));
const text = z.string().check(z.minLength(1));

export const listSchema = z
  .strictObject({
    schema_version: z.literal(1),
    /** Probabilities from which a customer counts as medium and high risk. */
    cutoffs: z.strictObject({ medium: share, high: share }),
    groups: z.array(text).check(z.minLength(1)),
    features: z.array(z.strictObject({ name: text, group: text, limits: z.tuple([z.number(), z.number()]) })),
    sliders: z.array(text).check(z.minLength(1)),
    /** One entry per customer, in the order of their IDs. */
    statements: z.array(z.int().check(z.gte(1), z.lte(MONTHS))),
    /** The feature group that moved LightGBM's score most: its position in groups plus 1, negative if it lowered the score. */
    strongest: z.array(z.int()),
    scores: z.strictObject({ lightgbm: z.array(share), gru: z.array(share), ensemble: z.array(share) }),
  })
  .check(
    z.refine(({ statements, strongest, scores, groups }) => {
      const complete = [strongest, ...MODEL_IDS.map((id) => scores[id])].every((column) => column.length === statements.length);
      return complete && strongest.every((group) => group !== 0 && Math.abs(group) <= groups.length);
    }, "the columns don't fit together"),
    z.refine(({ sliders, features }) => sliders.every((name) => features.some((feature) => feature.name === name)),
      "a slider has no history"),
  );
export type IllustrativeList = z.infer<typeof listSchema>;

export const detailSchema = z.strictObject({
  customers: z.array(z.strictObject({
    id: z.string().check(z.regex(/^ILL-\d{4}$/)),
    /** LightGBM, GRU and ensemble: the share of validation customers with a lower score. */
    percentiles: z.tuple([share, share, share]),
    /** SHAP by feature group, in log-odds, in the order of groups. */
    reasons: z.array(z.number()),
    /** One row per feature, oldest statement first. null is missing. */
    history: z.array(z.array(z.nullable(z.number()))),
  })),
});
export type IllustrativeDetail = z.infer<typeof detailSchema>["customers"][number];

export const illustrativeId = (index: number) => `ILL-${String(index + 1).padStart(4, "0")}`;
/** The position of a customer in the list, or -1 for anything that isn't an ID. */
export const indexOfId = (id: string) => (/^ILL-\d{4}$/.test(id) ? Number(id.slice(4)) - 1 : -1);
export const detailFile = (index: number) => `${String(Math.floor(index / PER_FILE)).padStart(2, "0")}.json`;
