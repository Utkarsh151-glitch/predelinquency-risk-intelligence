/** Checks the finished pages against ml/metrics.json itself, not against the site's own data file. */
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import metrics from "../../../ml/metrics.json";
import published from "../../public/data/site.json";
import { AppRoutes } from "../App";
import { METRICS } from "../data/metrics";

type Numbers = Record<string, number>;
type Intervals = Record<string, [number, number]>;

const open = async (path: string) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  await screen.findAllByRole("heading", { level: 2 });
  return document.querySelector("main")!;
};
const rowsOf = (table: HTMLElement) =>
  within(table).getAllByRole("row").slice(1).map((row) => [...row.children].map((cell) => cell.textContent!));
const number = (text: string) => Number(text.replace("−", "-").replace("+", "").replace("%", "")) / (text.includes("%") ? 100 : 1);
/** Half a unit in the last digit shown, plus a little for floating point. */
const rounding = (text: string) => 0.5000001 * 10 ** -((text.split(".")[1] ?? "").replace("%", "").length + (text.includes("%") ? 2 : 0));
const expectShown = (text: string, value: number) => expect(Math.abs(number(text) - value), `${text} for ${value}`).toBeLessThanOrEqual(rounding(text));

beforeEach(() => vi.stubGlobal("fetch", async () => new Response(JSON.stringify(published))));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Overview", () => {
  it("shows the measured headline result with its interval", async () => {
    const page = await open("/");
    const { metrics: values, intervals_95: intervals } = metrics.models.ensemble;
    expectShown(page.querySelector(".metric-headline .metric-value")!.textContent!, values.amex_metric);
    const [low, high] = intervals.amex_metric as [number, number];
    expect(page.textContent).toContain(`95% interval ${low.toFixed(3)} to ${high.toFixed(3)}`);
    expect(page.textContent).toContain(`${metrics.customers.toLocaleString("en-US")} test customers`);
  });

  it("says in plain words what the riskiest 10% contain", async () => {
    const text = (await open("/")).querySelector("#in-practice")!.textContent!;
    const [found, share] = text.match(/[\d.]+%/g)!.slice(1) as [string, string];
    expectShown(found, metrics.models.ensemble.metrics.precision_top_10pct);
    expectShown(share, metrics.models.ensemble.metrics.recall_top_10pct);
    expect(text).toContain("ranked by the ensemble");
  });

  it("has a single large number and links to every other page", async () => {
    const page = await open("/");
    expect(page.querySelectorAll(".metric-headline")).toHaveLength(1);
    expect([...page.querySelectorAll(".page-list a")].map((a) => a.getAttribute("href"))).toEqual(
      ["/models", "/performance", "/calibration", "/drivers", "/data", "/method"]);
  });

  it("describes the chart with the measured numbers", async () => {
    await open("/");
    const label = screen.getByRole("img", { name: /Weighted AmEx metric/ }).getAttribute("aria-label")!;
    for (const id of ["ensemble", "lightgbm", "gru"] as const)
      expect(label).toContain(metrics.models[id].metrics.amex_metric.toFixed(3));
  });
});

describe("Model comparison", () => {
  it("lists every metric and interval of every model", async () => {
    await open("/models");
    const rows = rowsOf(screen.getByRole("table", { name: /All numbers/ }));
    expect(rows).toHaveLength(METRICS.length);
    let checked = 0;
    rows.forEach((cells, i) => {
      (["ensemble", "lightgbm", "gru"] as const).forEach((id, j) => {
        const key = METRICS[i]!.key;
        const value = (metrics.models[id].metrics as Numbers)[key];
        const text = cells[j + 1]!;
        if (value === undefined) return expect(text).toBe("not applicable");
        const [shown, low, high] = text.match(/^(\S+) \((\S+) to (\S+)\)$/)!.slice(1) as [string, string, string];
        const interval = (metrics.models[id].intervals_95 as unknown as Intervals)[key]!;
        expectShown(shown, value);
        expectShown(low, interval[0]);
        expectShown(high, interval[1]);
        checked += 1;
      });
    });
    expect(checked).toBe(Object.values(metrics.models).reduce((n, model) => n + Object.keys(model.metrics).length, 0));
  });

  it("lists every paired difference with the right verdict", async () => {
    await open("/models");
    screen.getByRole("button", { name: "Show data" }).click();
    const rows = rowsOf(await screen.findByRole("table", { name: /Difference from LightGBM/ }));
    const expected = (["ensemble", "gru"] as const).flatMap((id) =>
      Object.entries(metrics.differences[`${id}_minus_lightgbm`]).map(([key, gap]) => ({ key, ...gap })));
    expect(rows).toHaveLength(expected.length);
    rows.forEach(([, , difference, interval, result], i) => {
      const { key, observed, interval_95 } = expected[i]!;
      const [low, high] = interval!.split(" to ") as [string, string];
      expectShown(difference!, observed);
      expectShown(low, interval_95[0]!);
      expectShown(high, interval_95[1]!);
      const sign = key.startsWith("brier") ? -1 : 1;
      expect(result).toBe(interval_95[0]! * interval_95[1]! <= 0 ? "tie" : observed * sign > 0 ? "better" : "worse");
    });
  });

  it("starts with the full table closed on a narrow screen", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    await open("/models");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Show data" })).toHaveLength(2);
  });

  it("draws one chart per metric and recommends what the result supports", async () => {
    const page = await open("/models");
    expect(page.querySelectorAll(".chart-grid svg")).toHaveLength(METRICS.length);
    expect(page.textContent).toContain(
      "LightGBM: a single model that ties the ensemble on the main metric and explains each score exactly.");
  });
});
