import { describe, expect, it } from "vitest";
import detail from "../../public/data/illustrative/00.json";
import published from "../../public/data/illustrative/list.json";
import { historyGroups, labelPlaces, type HistoryLine } from "./history";
import { detailSchema, listSchema } from "./illustrative";

const list = listSchema.parse(published);
const customers = detailSchema.parse(detail).customers;

describe("statement history", () => {
  it("scales each feature to its real range and counts back from the latest statement", () => {
    const customer = customers[2]!; // three statements
    const groups = historyGroups(list, customer);
    expect(groups.map((group) => group.name)).toEqual(["Balance", "Delinquency", "Payment", "Risk", "Spend"]);
    const p2 = groups[2]!.lines[0]!;
    const index = list.features.findIndex((feature) => feature.name === "P_2");
    const [low, high] = list.features[index]!.limits;
    expect(p2.points.map((point) => point.statement)).toEqual([-2, -1, 0]);
    p2.points.forEach((point, i) => {
      const value = customer.history[index]![i]!;
      expect(point.value).toBe(value);
      if (value !== null) expect(point.scaled! * (high - low) + low).toBeCloseTo(value, 10);
    });
  });

  it("keeps names apart, and leaves out a feature that is always missing", () => {
    const line = (name: string, ...values: (number | null)[]): HistoryLine => ({
      name, points: values.map((value, i) => ({ statement: i - values.length + 1, value, scaled: value })),
    });
    const places = labelPlaces([line("a", 0.5, 0.52), line("b", 0.1, 0.5), line("c", null, null), line("d", 0.9, null)], 0.1);
    expect(places).toEqual([
      { name: "b", statement: 0, y: 0.5 }, { name: "a", statement: 0, y: 0.6 }, { name: "d", statement: -1, y: 0.9 },
    ]);
  });
});
