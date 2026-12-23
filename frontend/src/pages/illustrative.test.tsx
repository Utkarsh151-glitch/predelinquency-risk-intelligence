import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import list from "../../public/data/illustrative/list.json";
import { AppRoutes } from "../App";
import { publicFiles } from "../test-files";

const LABEL =
  "Illustrative customers: generated from aggregate statistics, not real people. These scores are real outputs of the models trained on real data; the models’ measured accuracy on real customers is on the Performance page.";

const open = async (path: string) => {
  render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
  await screen.findByRole("heading", { level: 1 });
  return document.querySelector("main")!;
};
const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

beforeEach(() => {
  vi.stubGlobal("fetch", publicFiles);
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the explorer", () => {
  it("starts with the label, which has no way to close it", async () => {
    const page = await open("/illustrative");
    const label = page.firstElementChild!;
    expect(label.textContent).toBe(LABEL);
    expect(label.querySelector("button")).toBeNull();
  });

  it("lists the riskiest customers first, with their real scores", async () => {
    await open("/illustrative");
    expect(screen.getByRole("status").textContent).toBe("2,000 of 2,000 illustrative customers match");
    expect(rows()).toHaveLength(25);
    const [id, score, band] = [...rows()[0]!.children].map((cell) => cell.textContent!);
    expect(score).toBe(Math.max(...list.scores.lightgbm).toFixed(3));
    expect(list.scores.lightgbm[Number(id!.slice(4)) - 1]!.toFixed(3)).toBe(score);
    expect(band).toBe("HIGH");
  });

  it("filters, and goes back to the first page when a filter changes", async () => {
    await open("/illustrative?page=2");
    expect(screen.getByText(/^26 to 50 of/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Risk band"), { target: { value: "LOW" } });
    expect(screen.getByText(/^1 to 25 of/)).toBeTruthy();
    expect(new Set(rows().map((row) => row.children[2]!.textContent))).toEqual(new Set(["LOW"]));
    fireEvent.change(screen.getByLabelText("Search by ID"), { target: { value: "nobody" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear the filters" }));
    expect(screen.getByRole("status").textContent).toContain("2,000 of 2,000");
  });
});

/** The scoring function, as far as the page can see it. */
const answerWith = (answer: (body: { id: string; scope: string; values: Record<string, number> }) => Response) => {
  const asked: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, options?: RequestInit) => {
    if (url !== "/api/score") return publicFiles(url);
    const body = JSON.parse(options!.body as string);
    asked.push(body);
    return answer(body);
  });
  return asked;
};
const score = (probability: number, band: string) => ({ probability, band, percentile: 0.5 });
const answered = (id: string) => ({
  id, reasons: [1, -1, 0.5, 0, 0, 0],
  scores: { lightgbm: score(0.111, "LOW"), gru: score(0.555, "MEDIUM"), ensemble: score(0.999, "HIGH") },
});
const afterScores = () => rowsOf(".what-if-scores").map((cells) => cells[2]);
const rowsOf = (box: string) =>
  within(document.querySelector<HTMLElement>(`${box} table`)!).getAllByRole("row").slice(1).map((row) => [...row.children].map((cell) => cell.textContent!));

describe("an illustrative customer", () => {
  const index = 269; // ILL-0270
  const original = (["lightgbm", "gru", "ensemble"] as const).map((model) => `${list.scores[model][index]!.toFixed(3)}HIGH`);

  it("shows the label, the ID in the title and the published scores", async () => {
    const page = await open("/illustrative/ILL-0270");
    expect(page.firstElementChild!.textContent).toBe(LABEL);
    expect((await screen.findByRole("heading", { level: 1, name: "ILL-0270" }))).toBeTruthy();
    expect(document.title).toContain("Illustrative customer ILL-0270");
    expect(afterScores()).toEqual(original);
    expect(screen.getByText("Feature names are anonymized by American Express; only the group is known.")).toBeTruthy();
  });

  it("sends only the moved slider and shows the answer", async () => {
    const asked = answerWith(({ id }) => Response.json(answered(id)));
    await open("/illustrative/ILL-0270");
    fireEvent.click(await screen.findByLabelText("all 13 months"));
    fireEvent.change(screen.getByLabelText("Payment · P_2, slider"), { target: { value: "0.8" } });
    expect(screen.getByText("Updating the scores…")).toBeTruthy();
    expect(afterScores()).toEqual(original);
    await waitFor(() => expect(afterScores()).toEqual(["0.111LOW", "0.555MEDIUM", "0.999HIGH"]));
    expect(asked).toEqual([{ id: "ILL-0270", scope: "all", values: { P_2: expect.closeTo(0.8, 1) } }]);
    expect(rowsOf(".what-if-scores").map((cells) => cells[1])).toEqual(original);

    fireEvent.click(screen.getByRole("button", { name: "Reset all sliders" }));
    expect(afterScores()).toEqual(original);
  });

  it.each([
    ["the function fails", () => new Response("", { status: 500 }), "couldn’t be reached"],
    ["the limit is reached", () => new Response("", { status: 429 }), "too many changes"],
    ["the answer is not what was agreed", () => Response.json({ id: "ILL-0270", scores: {} }), "couldn’t be reached"],
    ["the answer is for someone else", () => Response.json(answered("ILL-0001")), "couldn’t be reached"],
  ])("returns to the original scores when %s", async (_, answer, message) => {
    answerWith(answer);
    await open("/illustrative/ILL-0270");
    const slider = await screen.findByLabelText<HTMLInputElement>("Payment · P_2, slider");
    const before = slider.value;
    fireEvent.change(slider, { target: { value: "0.8" } });
    expect((await screen.findByRole("alert")).textContent).toContain(message);
    expect(slider.value).toBe(before);
    expect(afterScores()).toEqual(original);
  });

  it("says when an ID doesn't exist", async () => {
    await open("/illustrative/ILL-9999");
    expect(await screen.findByRole("heading", { level: 1, name: "There is no illustrative customer with this ID" })).toBeTruthy();
  });
});
