import type * as z from "zod/mini";
import { siteSchema, type Site } from "./schema";

export const SITE_DATA_URL = "/data/site.json";

/** Says what is wrong in words a reader can act on. The page shows this and no results. */
export class SiteDataError extends Error {
  readonly problems: string[];

  constructor(message: string, problems: string[] = []) {
    super(message);
    this.name = "SiteDataError";
    this.problems = problems;
  }
}

function describe(issue: z.core.$ZodIssue): string {
  const place = issue.path.join(".") || "whole file";
  if (issue.code === "invalid_type") return `${place}: missing, or not of type ${issue.expected}`;
  if (issue.code === "unrecognized_keys") return `${place}: unknown field ${issue.keys.join(", ")}`;
  if (issue.code === "custom") return `${place}: ${issue.message}`;
  return `${place}: value not allowed`;
}

export function parse<T>(schema: z.ZodMiniType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  throw new SiteDataError(
    "The data file doesn’t have the expected contents.",
    result.error.issues.map(describe),
  );
}

export const parseSite = (data: unknown): Site => parse(siteSchema, data);

/** Downloads a data file and checks it. Fails with a SiteDataError and never returns unchecked data. */
export async function load<T>(url: string, schema: z.ZodMiniType<T>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new SiteDataError("The data file couldn’t be downloaded. Check your connection and reload the page.");
  }
  if (!response.ok) throw new SiteDataError(`The data file couldn’t be downloaded (error ${response.status}).`);
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new SiteDataError("The data file isn’t valid JSON.");
  }
  return parse(schema, data);
}

export const loadSite = (url = SITE_DATA_URL): Promise<Site> => load(url, siteSchema);
