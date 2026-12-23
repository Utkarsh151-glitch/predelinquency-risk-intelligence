/** What the SHAP totals say, as rows for the charts and as headings chosen by rule. */
import type { Bar } from "../charts/draw";
import type { Site } from "./schema";

/** The groups with features in them. The length of the history has none, and appears only in the table. */
const featureGroups = ({ drivers }: Site) => drivers.groups.filter((group) => group.top.length > 0);

export const groupBars = (site: Site): Bar[] =>
  featureGroups(site).map(({ name, mean_abs_shap: value }) => ({ name, value }));

const label = (group: string, feature: string) => `${group} · ${feature}`;

/** The top features of each group. The group with the largest single feature comes first. */
export function featureBars(site: Site): Bar[] {
  const groups = [...featureGroups(site)].sort((a, b) => b.top[0]!.mean_abs_shap - a.top[0]!.mean_abs_shap);
  return groups.flatMap(({ name, top }, g) =>
    top.map((feature, i) => ({
      name: label(name, feature.name), value: feature.mean_abs_shap, strong: g === 0 && i === 0, apart: g > 0 && i === 0,
    })));
}

const MOST = 0.75;
const list = (names: string[]) => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const capitalized = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** Names the fewest groups that together carry at least 75% of the total. */
export function groupsHeading({ drivers }: Site): string {
  const groups = [...drivers.groups].sort((a, b) => b.mean_abs_shap - a.mean_abs_shap);
  const total = groups.reduce((sum, group) => sum + group.mean_abs_shap, 0);
  let carried = 0;
  const needed = groups.filter((group) => {
    const before = carried;
    carried += group.mean_abs_shap;
    return before < MOST * total;
  });
  return capitalized(`${list(needed.map((group) => group.name.toLowerCase()))} features carry most of the weight`);
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** "almost five times" for 4.7: up to 0.35 below a whole number is "almost", otherwise "more than" the one below. */
export function times(ratio: number): string {
  const above = Math.ceil(ratio - 1e-9);
  const word = (n: number) => WORDS[n] ?? String(n);
  if (Math.abs(ratio - above) < 1e-9) return `${word(above)} times`;
  return above - ratio <= 0.35 ? `almost ${word(above)} times` : `more than ${word(above - 1)} times`;
}

export function topFeatureHeading(site: Site): string {
  const [first, second] = featureGroups(site)
    .flatMap((group) => group.top)
    .sort((a, b) => b.mean_abs_shap - a.mean_abs_shap);
  const ratio = first!.mean_abs_shap / second!.mean_abs_shap;
  return ratio >= 1.65
    ? `One feature, ${first!.name}, counts ${times(ratio)} as much as the next`
    : `No single feature stands out: ${first!.name} is only just ahead of ${second!.name}`;
}
