/** The local pages, with a made-up customer instead of the Python API. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import list from "../../public/data/illustrative/list.json";
import { AppRoutes } from "../App";
import { DEFAULTS } from "../data/explorer";
import { publicFiles } from "../test-files";
import { listAddress } from "./api";

const LABEL = "Real customers from your own copy of the data. Local only. Don’t publish or share.";
const ID = "0a1b2c3d".repeat(8);
const score = (probability: number, risk_level: string) => ({ probability, risk_level, calibrated: true });
const customer = {
  customer_id: ID, n_statements: 2,
  scores: { lightgbm: score(0.812, "HIGH"), gru: score(0.5, "MEDIUM"), ensemble: score(0.1, "LOW") },
  reasons: [{ group: "Payment", direction: "lowers", contribution: -1.5 }, { group: "Spend", direction: "raises", contribution: 0.2 }],
};
const answers: Record<string, unknown> = {
  "/local-api/": { message: "Pre-Delinquency Risk Engine is running" },
  "/local-api/customers": {
    total_customers: 60, high_risk: 30, medium_risk: 20, low_risk: 10, limit: 25, offset: 0, customers: [customer],
  },
  [`/local-api/customers/${ID}`]: {
    ...customer,
    history: {
      dates: ["2018-02-10", "2018-03-12"],
      features: list.features.map(({ name, group }) => ({ name, group, values: [0.5, null] })),
    },
  },
};
let asked: string[];
const open = (path: string) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);

beforeEach(() => {
  asked = [];
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", async (url: string) => {
    if (!url.startsWith("/local-api")) return publicFiles(url);
    asked.push(url);
    const answer = answers[url.split("?")[0]!];
    return answer ? Response.json(answer) : Response.json({ detail: "Customer not found" }, { status: 404 });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the menu", () => {
  it("shows the local pages only while the API runs", async () => {
    open("/");
    expect(await screen.findByRole("link", { name: "Local" })).toBeTruthy();
    cleanup();
    vi.stubGlobal("fetch", publicFiles);
    open("/");
    await screen.findByRole("heading", { level: 1 });
    await new Promise((later) => setTimeout(later, 100));
    expect(screen.queryByRole("link", { name: "Local" })).toBeNull();
  });
});

describe("local customers", () => {
  it("turns the filters into one page from the API", () => {
    const address = listAddress({ ...DEFAULTS, search: " 0A1 ", band: "HIGH", model: "gru", low: 0.2, sort: "fewest", page: 3 }, 25);
    expect(address).toBe("/customers?model=gru&customer_id=0a1&min_probability=0.2&max_probability=1&limit=25&offset=50"
      + "&risk_level=HIGH&sort=n_statements&descending=false");
  });

  it("shows the label, the counts of the filtered set and the customers", async () => {
    open("/local/customers");
    expect(await screen.findByText("customers match the filters")).toBeTruthy();
    expect(document.querySelector("main")!.firstElementChild!.textContent).toBe(LABEL);
    expect([...document.querySelectorAll(".results .legend .num")].map((n) => n.textContent)).toEqual(["30", "20", "10"]);
    expect(screen.getByText("These counts describe the matching customers, not the whole sample.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "0a1b2c3d0a1b…" }).getAttribute("href")).toBe(`/local/customers/${ID}`);
    expect(screen.getByText("lowers the score")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(asked.at(-1)).toContain("offset=25"));
  });

  it("shows one customer without a what-if panel", async () => {
    open(`/local/customers/${ID}`);
    expect(await screen.findByRole("heading", { level: 1, name: ID })).toBeTruthy();
    expect(document.querySelector("main")!.firstElementChild!.textContent).toBe(LABEL);
    expect(screen.getByText(/Statements: 2, from February 2018 to March 2018/)).toBeTruthy();
    expect(document.querySelector("input[type=range]")).toBeNull();
    expect(document.title).toContain("Local customers");
  });

  it("says what is wrong", async () => {
    open("/local/customers/unknown");
    expect((await screen.findByRole("alert")).textContent).toContain("Customer not found");
  });
});
