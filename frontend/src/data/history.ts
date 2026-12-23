/** The statements of an illustrative customer, as lines for the charts. */
import { MONTHS, type IllustrativeDetail, type IllustrativeList } from "./illustrative";

export interface HistoryPoint {
  /** 0 is the latest statement, -1 the one before. */
  statement: number;
  value: number | null;
  /** 0 at the 1st and 1 at the 99th percentile of the real training data. */
  scaled: number | null;
}
export interface HistoryLine {
  name: string;
  points: HistoryPoint[];
}
export interface HistoryGroup {
  name: string;
  lines: HistoryLine[];
}

export function historyGroups({ groups, features }: Pick<IllustrativeList, "groups" | "features">, { history }: Pick<IllustrativeDetail, "history">): HistoryGroup[] {
  const lines = features.map(({ name, group, limits: [low, high] }, i) => {
    const row = history[i]!;
    const points = row.map((value, j) => ({
      statement: j - (row.length - 1), value, scaled: value === null ? null : (value - low) / (high - low),
    }));
    return { group, line: { name, points } };
  });
  return groups
    .map((name) => ({ name, lines: lines.filter(({ group }) => group === name).map(({ line }) => line) }))
    .filter((group) => group.lines.length > 0);
}

export const FIRST_STATEMENT = -(MONTHS - 1);

/** Where to write each line's name: next to its last value, moved apart so that no two names overlap. */
export function labelPlaces(lines: HistoryLine[], gap: number): { name: string; statement: number; y: number }[] {
  const places = lines
    .flatMap(({ name, points }) => {
      const last = points.findLast((point) => point.scaled !== null);
      return last ? [{ name, statement: last.statement, y: last.scaled! }] : [];
    })
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < places.length; i++) places[i]!.y = Math.max(places[i]!.y, places[i - 1]!.y + gap);
  return places;
}
