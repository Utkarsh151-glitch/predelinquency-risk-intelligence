import { describe, expect, it } from "vitest";
import published from "../../public/data/illustrative/list.json";
import { BANDS } from "./bands";
import { DEFAULTS, matching, pageOf, PAGE_SIZE, readFilters, writeFilters, type Filters } from "./explorer";
import { listSchema } from "./illustrative";

const list = listSchema.parse(published);
const find = (filters: Partial<Filters>) => matching(list, { ...DEFAULTS, ...filters });

describe("the address", () => {
  it("keeps every filter", () => {
    const filters: Filters = { search: "04", band: "HIGH", model: "gru", low: 0.2, high: 0.9, sort: "fewest", page: 3 };
    expect(readFilters(new URLSearchParams(writeFilters(filters)))).toEqual(filters);
    expect(writeFilters(DEFAULTS)).toEqual({});
  });

  it("falls back to the defaults for anything it doesn't know", () => {
    expect(readFilters(new URLSearchParams("band=X&model=best&low=-1&high=abc&sort=up&page=0"))).toEqual(DEFAULTS);
  });
});

describe("matching customers", () => {
  it("counts every customer in exactly one band", () => {
    const sizes = BANDS.map((band) => find({ band }).length);
    expect(sizes.reduce((a, b) => a + b)).toBe(list.statements.length);
  });

  it("filters and sorts by the chosen model", () => {
    const rows = find({ model: "gru", low: 0.4, high: 0.7 });
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((row, i) => {
      expect(row.probability).toBe(list.scores.gru[Number(row.id.slice(4)) - 1]);
      expect(row.probability >= 0.4 && row.probability <= 0.7).toBe(true);
      if (i > 0) expect(row.probability).toBeLessThanOrEqual(rows[i - 1]!.probability);
    });
  });

  it("searches by ID, in any case", () => {
    expect(find({ search: " ill-0427 " }).map((row) => row.id)).toEqual(["ILL-0427"]);
    expect(find({ search: "real" })).toEqual([]);
  });

  it("never runs past the last page", () => {
    const last = pageOf(find({}), 999);
    expect(last.page).toBe(Math.ceil(list.statements.length / PAGE_SIZE));
    expect(last.rows.length).toBeGreaterThan(0);
    expect(pageOf([], 5)).toEqual({ page: 1, pages: 1, start: 0, rows: [] });
  });
});
