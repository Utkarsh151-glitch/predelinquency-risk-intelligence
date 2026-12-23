import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import published from "../public/data/site.json";
import { AppRoutes } from "./App";
import { PUBLIC_PAGES } from "./pages/registry";
import { publicFiles } from "./test-files";

const respond = (data: unknown) => vi.stubGlobal("fetch", async () => new Response(JSON.stringify(data)));
const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.stubGlobal("fetch", publicFiles);
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("pages", () => {
  it.each(PUBLIC_PAGES)("$path has its title, one main heading and the footer", async ({ path, title }) => {
    open(path);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe(title);
    expect(document.title).toContain(title);
    expect(screen.getByText("Built by Utkarsh Vaibhav")).toBeTruthy();
    const links = [...document.querySelectorAll(".footer a")].map((a) => a.textContent);
    expect(links).toEqual(["GitHub", "LinkedIn", "Repository", "Model card", "Data rules"]);
  });

  it("shows a 404 page for an unknown address", () => {
    open("/nothing-here");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("There is no page at this address");
    expect(document.title).toContain("Page not found");
  });

  it("moves focus to the new page after a menu click", async () => {
    open("/");
    fireEvent.click(await screen.findByRole("link", { name: "Data" }));
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("The data");
    expect(document.activeElement?.id).toBe("main");
  });
});

describe("an invalid data file", () => {
  it("shows what is wrong and no results", async () => {
    respond({ ...published, models: { ...published.models, gru: {} } });
    open("/");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("models.gru.amex_metric");
    expect(alert.textContent).toContain("No results are shown");
    expect(document.body.textContent).not.toMatch(/0\.79/);
  });
});
