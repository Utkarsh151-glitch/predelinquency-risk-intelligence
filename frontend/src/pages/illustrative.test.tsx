import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import list from "../../public/data/illustrative/list.json";
import { AppRoutes } from "../App";
import { publicFiles } from "../test-files";

export const LABEL =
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
