// @vitest-environment node
/** What the scoring function accepts, refuses and limits. */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { History } from "./features";
import { createHandler } from "./handler";
import { RateLimit } from "./limit";
import type { Package } from "./package";
import { applyChange, readRequest } from "./request";
import type { Meta } from "./scorer";

const meta = {
  numeric: ["P_2", "B_4"],
  categorical: ["B_30"],
  sliders: ["P_2"],
  features: [{ name: "P_2", group: "Payment", limits: [0, 1] }, { name: "B_4", group: "Balance", limits: [0, 1] }],
} as unknown as Meta;
/** Three statements of P_2, B_4 and B_30. */
const history: History = { values: Float32Array.of(0.25, 0.1, 0, NaN, 0.2, 0, 0.5, 0.3, 1), days: Int32Array.of(0, 30, 61) };
const request = (change: object = {}) => ({ id: "ILL-0001", scope: "latest", values: { P_2: 0.5 }, ...change });

describe("readRequest", () => {
  it("accepts an ID, a scope and slider values", () => expect(readRequest(request(), meta)).toEqual(request()));

  it.each([
    ["a list", []],
    ["nothing", null],
    ["an extra field", request({ debug: true })],
    ["a real-looking ID", request({ id: "0a1b2c" })],
    ["a longer ID", request({ id: "ILL-00011" })],
    ["a path as ID", request({ id: "../ILL-0001" })],
    ["an unknown scope", request({ scope: "first" })],
    ["no values", request({ values: {} })],
    ["a feature without a slider", request({ values: { B_4: 0.5 } })],
    ["an inherited name", request({ values: JSON.parse('{"__proto__": 1}') as object })],
    ["a value below the limit", request({ values: { P_2: -0.01 } })],
    ["a value above the limit", request({ values: { P_2: 1.01 } })],
    ["text as value", request({ values: { P_2: "0.5" } })],
    ["no number", request({ values: { P_2: null } })],
  ])("refuses %s", (_, body) => expect(typeof readRequest(body, meta)).toBe("string"));
});

describe("applyChange", () => {
  const column = (result: History, i: number) => [0, 1, 2].map((row) => result.values[row * 3 + i]!);
  const change = (scope: "latest" | "all", value: number, from = history) =>
    applyChange(from, { id: "ILL-0001", scope, values: { P_2: value } }, meta);

  it("changes only the latest statement", () => {
    expect(column(change("latest", 0.75), 0)).toEqual([0.25, NaN, 0.75]);
    expect(column(change("latest", 0.75), 1)).toEqual(column(history, 1));
    expect(history.values[6]).toBe(0.5); // the original is untouched
  });
  it("moves all months by the same amount, stops at the limits and keeps gaps", () => {
    expect(column(change("all", 0.75), 0)).toEqual([0.5, NaN, 0.75]);
    expect(column(change("all", 0), 0)).toEqual([0, NaN, 0]);
  });
  it("fills every month if the latest value was missing", () => {
    const values = history.values.slice();
    values[6] = NaN;
    expect(column(change("all", 0.75, { ...history, values }), 0)).toEqual([0.75, 0.75, 0.75]);
  });
});

describe("RateLimit", () => {
  it("counts each visitor on their own and starts again after the window", () => {
    const limit = new RateLimit(2, 10_000);
    expect([limit.check("a", 0), limit.check("a", 1), limit.check("a", 4_000)]).toEqual([0, 0, 6]);
    expect(limit.check("b", 4_000)).toBe(0);
    expect(limit.check("a", 10_000)).toBe(0);
  });
  it("doesn't grow without end", () => {
    const limit = new RateLimit(1, 10_000, 3);
    for (let i = 0; i < 100; i++) limit.check(`visitor ${i}`, i);
    expect((limit as unknown as { visitors: Map<string, unknown> }).visitors.size).toBeLessThanOrEqual(3);
  });
});

describe("handler", () => {
  let server: Server;
  const score = vi.fn(async () => ({ scores: {}, reasons: [] }));
  const start = async (load?: () => Promise<Package>, requests = 100) => {
    const fake = { scorer: { meta, score }, customer: (id: string) => (id === "ILL-0001" ? history : null) } as unknown as Package;
    server = createServer(createHandler(load ?? (async () => fake), new RateLimit(requests, 60_000)));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return (body: unknown, init: RequestInit = {}) =>
      fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...init });
  };
  afterEach(() => {
    server.close();
    score.mockClear();
    vi.restoreAllMocks();
  });

  it("scores a valid request", async () => {
    const response = await (await start())(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ id: "ILL-0001", scores: {}, reasons: [] });
  });

  it("refuses everything else without scoring", async () => {
    const post = await start();
    const status = async (...args: Parameters<typeof post>) => (await post(...args)).status;
    expect(await status(request(), { method: "GET", body: undefined })).toBe(405);
    expect(await status(request(), { headers: { "content-type": "text/plain" } })).toBe(415);
    expect(await status(request(), { body: "{" })).toBe(400);
    expect(await status(request({ extra: 1 }))).toBe(400);
    expect(await status(request({ id: "ILL-9999" }))).toBe(404);
    expect(await status(request({ id: "x".repeat(3_000) }))).toBe(413);
    expect(score).not.toHaveBeenCalled();
  });

  it("limits requests per visitor", async () => {
    const post = await start(undefined, 2);
    expect([(await post(request())).status, (await post(request())).status]).toEqual([200, 200]);
    const third = await post(request());
    expect(third.status).toBe(429);
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("hides the cause of a failure, and tries again on the next request", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const load = vi.fn(async (): Promise<Package> => { throw new Error("C:/secret/path is missing"); });
    const post = await start(load);
    const response = await post(request());
    expect(response.status).toBe(500);
    expect(await response.text()).toBe('{"error":"Scoring failed"}');
    await post(request());
    expect(load).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(2);
  });
});
