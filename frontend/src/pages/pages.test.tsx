/** Checks the finished pages against ml/metrics.json itself, not against the site's own data file. */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

describe("Performance", () => {
  const show = (page: HTMLElement) => ({
    facts: [...page.querySelectorAll(".explorer dd")].map((node) => node.textContent!),
    counts: [...page.querySelectorAll(".matrix td .num")].map((node) => Number(node.textContent!.replaceAll(",", ""))),
  });
  const setCutoff = (value: string) => fireEvent.change(screen.getByRole("spinbutton"), { target: { value } });

  it.each(["0.01", "0.10", "0.50", "0.90", "0.99"])("shows the measured result at a cut-off of %s for every model", async (cutoff) => {
    const page = await open("/performance");
    const row = metrics.thresholds.probability.indexOf(Number(cutoff));
    setCutoff(cutoff);
    for (const [id, name] of [["lightgbm", "LightGBM"], ["gru", "GRU"], ["ensemble", "Ensemble"]] as const) {
      fireEvent.click(screen.getByRole("radio", { name }));
      const measured = metrics.thresholds[id];
      const [flagged, found] = [measured.flagged[row]!, measured.defaults_found[row]!];
      const { facts, counts } = show(page);
      expectShown(facts[0]!, flagged / metrics.customers);
      expectShown(facts[1]!, measured.precision[row]!);
      expectShown(facts[2]!, measured.recall[row]!);
      expect(counts.slice(0, 1)).toEqual([found]);
      expect(counts[2]).toBe(flagged - found);
      expect(counts.reduce((a, b) => a + b)).toBe(metrics.customers);
    }
  });

  it("weights the non-defaulters in every figure, not only in the matrix", async () => {
    const page = await open("/performance");
    const raw = show(page);
    fireEvent.click(screen.getByRole("radio", { name: /Weighted/ }));
    const { facts, counts } = show(page);
    expect(counts).toEqual([raw.counts[0], raw.counts[1], raw.counts[2]! * 20, raw.counts[3]! * 20]);
    expectShown(facts[0]!, (counts[0]! + counts[2]!) / counts.reduce((a, b) => a + b));
    expectShown(facts[1]!, counts[0]! / (counts[0]! + counts[2]!));
    expect(facts[2]).toBe(raw.facts[2]);
  });

  it("ignores a cut-off outside the measured range", async () => {
    const page = await open("/performance");
    const before = show(page);
    setCutoff("1.5");
    setCutoff("");
    expect(show(page)).toEqual(before);
  });

  it("lists every measured point of both curves", async () => {
    await open("/performance");
    screen.getAllByRole("button", { name: "Show data" }).forEach((button) => fireEvent.click(button));
    const roc = rowsOf(screen.getByRole("table", { name: /defaulters found, for/ }));
    const pr = rowsOf(screen.getByRole("table", { name: /flagged customers who defaulted, for/ }));
    expect(roc).toHaveLength(metrics.curves.false_positive_rate.length);
    expect(pr).toHaveLength(metrics.curves.recall.length);
    (["lightgbm", "gru", "ensemble"] as const).forEach((id, j) => {
      roc.forEach((cells, i) => expectShown(cells[j + 1]!, metrics.curves[id].tpr[i]!));
      pr.forEach((cells, i) => expectShown(cells[j + 1]!, metrics.curves[id].precision[i]!));
    });
  });
});

const openTables = () =>
  screen.getAllByRole("button", { name: "Show data" }).forEach((button) => fireEvent.click(button));

describe("Calibration", () => {
  it.each(["LightGBM", "Ensemble"])("counts every test customer and defaulter once for %s", async (name) => {
    await open("/calibration");
    openTables();
    const rows = rowsOf(screen.getByRole("table", { name: new RegExp(`^${name}: predicted`) }));
    const customers = rows.map((cells) => Number(cells[1]!.replaceAll(",", "")));
    expect(customers.reduce((a, b) => a + b)).toBe(metrics.customers);
    // The shown rates are rounded to 0.1%, so the total can be off by half of that.
    const defaulters = rows.reduce((sum, cells, i) => sum + number(cells[3]!) * customers[i]!, 0);
    expect(Math.abs(defaulters - metrics.default_rate * metrics.customers)).toBeLessThan(0.0005 * metrics.customers);
    rows.forEach(([, , predicted, , interval, result]) => {
      const [low, high] = interval!.split(" to ").map(number) as [number, number];
      if (number(predicted!) < low - 0.001 || number(predicted!) > high + 0.001) expect(result).toBe("misses");
      if (number(predicted!) > low + 0.001 && number(predicted!) < high - 0.001) expect(result).toBe("matches");
    });
  });

  it("says that probabilities are relative to the subsampled dataset", async () => {
    expect((await open("/calibration")).textContent).toContain("relative to this subsampled dataset");
  });
});

describe("What drives risk", () => {
  it("lists every group and feature, and says what SHAP doesn't show", async () => {
    const page = await open("/drivers");
    openTables();
    const { groups } = published.drivers;
    const shownGroups = rowsOf(screen.getByRole("table", { name: /by feature group/ }));
    groups.forEach((group, i) => {
      expect(shownGroups[i]![0]).toBe(group.name);
      expectShown(shownGroups[i]![1]!, group.mean_abs_shap);
    });
    const features = new Map(rowsOf(screen.getByRole("table", { name: /most important features/ })).map(([name, value]) => [name, value!]));
    const measured = groups.flatMap((group) => group.top.map((feature) => ({ ...feature, name: `${group.name} · ${feature.name}` })));
    expect(features.size).toBe(measured.length);
    measured.forEach(({ name, mean_abs_shap }) => expectShown(features.get(name)!, mean_abs_shap));
    expect(page.textContent).toContain("not what causes a default");
  });
});

describe("Data", () => {
  it("shows the sampled and the weighted default rate", async () => {
    await open("/data");
    openTables();
    const [raw, weighted] = rowsOf(screen.getByRole("table", { name: /who defaulted$/ })).map((cells) => cells[1]!) as [string, string];
    const { defaults, non_defaults } = published.dataset;
    expectShown(raw, defaults / (defaults + non_defaults));
    expectShown(weighted, defaults / (defaults + 20 * non_defaults));
  });

  it("counts every customer once by number of statements", async () => {
    await open("/data");
    openTables();
    const rows = rowsOf(screen.getByRole("table", { name: /by number of statements/ }));
    expect(rows.map(([statements]) => Number(statements))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(rows.reduce((sum, cells) => sum + Number(cells[1]!.replaceAll(",", "")), 0)).toBe(published.dataset.customers);
  });
});

describe("Method", () => {
  it("links the plan and the exact code of the test run", async () => {
    const page = await open("/method");
    const links = [...page.querySelectorAll("a")].map((a) => a.getAttribute("href")!);
    expect(links.some((href) => href.endsWith("docs/PHASE4_PLAN.md"))).toBe(true);
    expect(links.some((href) => href.endsWith(`/commit/${published.evaluation.code_commit}`))).toBe(true);
    expect(page.querySelectorAll(".pipeline li")).toHaveLength(6);
    expect(page.textContent).toContain(`${metrics.customers.toLocaleString("en-US")} test`);
  });
});
