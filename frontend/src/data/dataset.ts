/** Headings about the dataset, chosen by rule. */
import { percent } from "./format";
import type { Site } from "./schema";

export function historyHeading({ dataset }: Site): string {
  const buckets = dataset.statements_per_customer;
  const longest = buckets.reduce((a, b) => (b.statements > a.statements ? b : a));
  const rest = buckets.filter((bucket) => bucket !== longest);
  const share = longest.customers / dataset.customers;
  const first = share > 0.5 ? `Most customers have all ${longest.statements} statements` : `${percent(share, 0)} of customers have all ${longest.statements} statements`;
  // The intervals must not even touch, so chance can't explain the difference.
  if (rest.every((bucket) => bucket.interval[0] > longest.interval[1])) return `${first}, and those with fewer default more often`;
  return `${first}, and the default rate doesn’t clearly depend on it`;
}

export function missingHeading({ dataset }: Site): string {
  const [first] = [...dataset.missing_by_group].sort((a, b) => b.average_missing - a.average_missing);
  return `${first!.name} features have the most gaps`;
}

const WORDS: Record<number, string> = { 2: "two", 3: "three", 4: "four", 5: "five" };

export function sampleHeading({ dataset }: Site): string {
  const n = Math.round(1 / dataset.default_rate);
  return `About one in ${WORDS[n] ?? n} customers defaults here, but only because most of the others were removed`;
}
