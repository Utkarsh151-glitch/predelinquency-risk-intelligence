/** What the scoring function accepts, and how a change is applied to a customer's statements. */
import type { History } from "./features";
import type { Meta } from "./scorer";

export type Scope = "latest" | "all";
export interface ChangeRequest {
  id: string;
  scope: Scope;
  /** New values on the latest statement, for the sliders that were moved. */
  values: Record<string, number>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Returns the request, or a sentence saying what is wrong with it. Anything that isn't known is refused. */
export function readRequest(body: unknown, meta: Pick<Meta, "sliders" | "features">): ChangeRequest | string {
  if (!isObject(body)) return "The request must be a JSON object";
  const { id, scope, values, ...rest } = body;
  if (Object.keys(rest).length > 0) return "Only id, scope and values are accepted";
  if (typeof id !== "string" || !/^ILL-\d{4}$/.test(id)) return "id must be an illustrative customer, such as ILL-0001";
  if (scope !== "latest" && scope !== "all") return "scope must be latest or all";
  if (!isObject(values) || Object.keys(values).length === 0) return "values must hold at least one slider";
  for (const [name, value] of Object.entries(values)) {
    if (!meta.sliders.includes(name)) return "values holds a feature that has no slider";
    const [low, high] = meta.features.find((feature) => feature.name === name)!.limits;
    if (typeof value !== "number" || !(value >= low && value <= high)) return `${name} must be a number from ${low} to ${high}`;
  }
  return { id, scope, values: values as Record<string, number> };
}

/**
 * "latest" replaces the value on the last statement. "all" moves every month by the same amount and stops at the limits,
 * so the shape of the history is kept. Missing months stay missing, unless the latest value is missing: then there is
 * nothing to measure the change from, and every month gets the new value.
 */
export function applyChange(history: History, { scope, values }: ChangeRequest, meta: Pick<Meta, "numeric" | "categorical" | "features">): History {
  const changed = history.values.slice();
  const width = meta.numeric.length + meta.categorical.length;
  const rows = history.days.length;
  for (const [name, value] of Object.entries(values)) {
    const column = meta.numeric.indexOf(name);
    const [low, high] = meta.features.find((feature) => feature.name === name)!.limits;
    const latest = history.values[(rows - 1) * width + column]!;
    if (scope === "all") {
      for (let row = 0; row < rows - 1; row++) {
        const cell = row * width + column;
        if (Number.isNaN(latest)) changed[cell] = value;
        else if (!Number.isNaN(changed[cell]!)) changed[cell] = Math.min(Math.max(changed[cell]! + value - latest, low), high);
      }
    }
    changed[(rows - 1) * width + column] = value;
  }
  return { values: changed, days: history.days };
}
