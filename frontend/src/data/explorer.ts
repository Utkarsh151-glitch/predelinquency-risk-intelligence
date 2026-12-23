/** The filters of the explorer, and how they read from and write to the page's address. */
import { bandOf, BANDS, type Band } from "./bands";
import { illustrativeId, type IllustrativeList } from "./illustrative";
import { MODEL_IDS, type ModelId } from "./schema";

export const SORTS = {
  highest: "Highest score first",
  lowest: "Lowest score first",
  id: "ID",
  fewest: "Fewest statements first",
} as const;
export type Sort = keyof typeof SORTS;

export interface Filters {
  search: string;
  band: Band | "ALL";
  model: ModelId;
  /** Lowest and highest probability, both included. */
  low: number;
  high: number;
  sort: Sort;
  /** Counted from 1. */
  page: number;
}

export const DEFAULTS: Filters = { search: "", band: "ALL", model: "lightgbm", low: 0, high: 1, sort: "highest", page: 1 };
export const PAGE_SIZE = 25;

const oneOf = <T extends string>(options: readonly T[], value: string | null, fallback: T): T =>
  options.find((option) => option === value) ?? fallback;
const numberIn = (value: string | null, low: number, high: number, fallback: number) => {
  const number = Number(value);
  return value !== null && value !== "" && number >= low && number <= high ? number : fallback;
};

/** Anything in the address that isn't understood falls back to its default. */
export function readFilters(params: URLSearchParams): Filters {
  return {
    search: params.get("search") ?? DEFAULTS.search,
    band: oneOf(["ALL", ...BANDS] as const, params.get("band"), DEFAULTS.band),
    model: oneOf(MODEL_IDS, params.get("model"), DEFAULTS.model),
    low: numberIn(params.get("low"), 0, 1, DEFAULTS.low),
    high: numberIn(params.get("high"), 0, 1, DEFAULTS.high),
    sort: oneOf(Object.keys(SORTS) as Sort[], params.get("sort"), DEFAULTS.sort),
    page: Math.floor(numberIn(params.get("page"), 1, 1e6, DEFAULTS.page)),
  };
}

/** Leaves out everything that has its default value. */
export const writeFilters = (filters: Filters): Record<string, string> =>
  Object.fromEntries(
    Object.entries(filters)
      .filter(([name, value]) => value !== DEFAULTS[name as keyof Filters])
      .map(([name, value]) => [name, String(value)]),
  );

export interface Row {
  id: string;
  probability: number;
  band: Band;
  statements: number;
  /** The feature group that moved LightGBM's score most, and whether it raised it. */
  reason: string;
  raises: boolean;
}

const ORDER: Record<Sort, (a: Row, b: Row) => number> = {
  highest: (a, b) => b.probability - a.probability,
  lowest: (a, b) => a.probability - b.probability,
  id: () => 0,
  fewest: (a, b) => a.statements - b.statements,
};

/** The matching customers. Customers that tie keep the order of their IDs. */
export function matching(list: IllustrativeList, { search, band, model, low, high, sort }: Filters): Row[] {
  const wanted = search.trim().toUpperCase();
  return list.scores[model]
    .map((probability, i): Row => {
      const strongest = list.strongest[i]!;
      return {
        id: illustrativeId(i), probability, band: bandOf(probability, list.cutoffs), statements: list.statements[i]!,
        reason: list.groups[Math.abs(strongest) - 1]!, raises: strongest > 0,
      };
    })
    .filter((row) =>
      row.id.includes(wanted) && (band === "ALL" || row.band === band) && row.probability >= low && row.probability <= high)
    .sort(ORDER[sort]);
}

/** One page of rows. A page number past the end gives the last page. */
export function pageOf(rows: Row[], wanted: number) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(wanted, pages);
  const start = (page - 1) * PAGE_SIZE;
  return { page, pages, start, rows: rows.slice(start, start + PAGE_SIZE) };
}
