/** The Python API on this computer. Only the development server has these pages; the public build leaves them out. */
import { useEffect, useState } from "react";
import * as z from "zod/mini";
import { BANDS } from "../data/bands";
import type { Filters, Row, Sort } from "../data/explorer";
import { parse, SiteDataError } from "../data/load";
import type { ModelId } from "../data/schema";

const BASE = "/local-api";

const share = z.number().check(z.gte(0), z.lte(1));
const score = z.object({ probability: share, risk_level: z.enum(BANDS) });
const listed = {
  customer_id: z.string().check(z.minLength(1)),
  n_statements: z.int(),
  scores: z.object({ lightgbm: score, gru: score, ensemble: score }),
  /** Strongest first. */
  reasons: z.array(z.object({ group: z.string(), contribution: z.number() })).check(z.minLength(1)),
};
export const pageSchema = z.object({
  total_customers: z.int(), high_risk: z.int(), medium_risk: z.int(), low_risk: z.int(), offset: z.int(),
  customers: z.array(z.object(listed)),
});
export const customerSchema = z.object({
  ...listed,
  history: z.object({
    dates: z.array(z.string()),
    features: z.array(z.object({ name: z.string(), group: z.string(), values: z.array(z.nullable(z.number())) })),
  }),
});
export type LocalPage = z.infer<typeof pageSchema>;
export type LocalCustomer = z.infer<typeof customerSchema>;

const ORDER: Record<Sort, string> = {
  highest: "sort=probability&descending=true",
  lowest: "sort=probability&descending=false",
  id: "sort=customer_id&descending=false",
  fewest: "sort=n_statements&descending=false",
};

export function listAddress({ search, band, model, low, high, sort, page }: Filters, size: number): string {
  const query = new URLSearchParams({
    model, customer_id: search.trim().toLowerCase(), min_probability: String(low), max_probability: String(high),
    limit: String(size), offset: String((page - 1) * size), ...(band !== "ALL" && { risk_level: band }),
  });
  return `/customers?${query}&${ORDER[sort]}`;
}

export const toRow = (customer: LocalPage["customers"][number], model: ModelId): Row => ({
  id: customer.customer_id, probability: customer.scores[model].probability, band: customer.scores[model].risk_level,
  statements: customer.n_statements, reason: customer.reasons[0]!.group, raises: customer.reasons[0]!.contribution > 0,
});

async function request<T>(path: string, schema: z.ZodMiniType<T>, signal: AbortSignal): Promise<T> {
  const response = await fetch(BASE + path, { signal });
  if (response.ok) return parse(schema, await response.json());
  const detail = await response.json().then((body: { detail?: unknown }) => body.detail, () => undefined);
  throw new SiteDataError(typeof detail === "string" ? detail : "The local API isn’t running. Start it with: python -m uvicorn app.main:app");
}

/** The answer for a path. The previous answer stays until the next one arrives. */
export function useLocal<T>(path: string, schema: z.ZodMiniType<T>): { data: T | null; error: string | null } {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    const stop = new AbortController();
    request(path, schema, stop.signal).then(
      (data) => !stop.signal.aborted && setState({ data, error: null }),
      (error: unknown) => !stop.signal.aborted && setState({ data: null, error: error instanceof Error ? error.message : String(error) }),
    );
    return () => stop.abort();
  }, [path, schema]);
  return state;
}

export const runningSchema = z.object({ message: z.literal("Pre-Delinquency Risk Engine is running") });
