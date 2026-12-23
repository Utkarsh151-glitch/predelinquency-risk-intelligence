/** The charts on the page of one illustrative customer. */
import { signed } from "../data/format";
import { FIRST_STATEMENT, labelPlaces, type HistoryLine } from "../data/history";
import type { DrawPlot } from "./PlotChart";

export interface Reason {
  name: string;
  value: number;
  original: number;
}

const MARGINS = { marginLeft: 124, marginRight: 4 };
const NUMBER = 56; // pixels for a number such as −0.93 next to its bar

/** Bars to the right raise the score, bars to the left lower it. A thin line keeps the original value visible. */
export const drawReasons = (reasons: Reason[], changed: boolean): DrawPlot => (Plot, width) => {
  const side = (width - MARGINS.marginLeft - MARGINS.marginRight) / 2; // pixels on each side of zero
  const longest = Math.max(0.1, ...reasons.flatMap(({ value, original }) => [Math.abs(value), Math.abs(original)]));
  const reach = (longest * side) / (side - NUMBER); // leaves room for the number after the longest bar
  const label = (sign: 1 | -1) =>
    Plot.text(reasons.filter(({ value }) => (value < 0 ? -1 : 1) === sign), {
      x: "value", y: "name", text: ({ value }: Reason) => signed(value, 2), textAnchor: sign === 1 ? "start" : "end", dx: 8 * sign,
      fill: "var(--ink)", fontFamily: "var(--mono)", stroke: "var(--surface)", strokeWidth: 4,
    });
  return {
    ...MARGINS, marginTop: 8, marginBottom: 48,
    x: { domain: [-reach, reach], label: "← lowers the score     raises it →", labelAnchor: "center", labelArrow: "none", ticks: 4, grid: true },
    y: { domain: reasons.map(({ name }) => name), label: null, tickSize: 0, padding: 0.3 },
    marks: [
      Plot.barX(reasons, { x: "value", y: "name", fill: "var(--axis)" }),
      ...(changed ? [Plot.tickX(reasons, { x: "original", y: "name", stroke: "var(--ink)", strokeWidth: 2 })] : []),
      label(1),
      label(-1),
      Plot.ruleX([0], { stroke: "var(--ink)" }),
    ],
  };
};

const DASHES = [undefined, "7 4", "2 4"];
export const HISTORY_HEIGHT = 240;

/** Up to three features on one scale. They differ by their dashes, because colour is kept for the models. */
export const drawHistory = (lines: HistoryLine[]): DrawPlot => (Plot) => {
  const scaled = lines.flatMap(({ points }) => points.flatMap((point) => point.scaled ?? []));
  const low = Math.min(0, ...scaled);
  const high = Math.max(1, ...scaled);
  const places = labelPlaces(lines, ((high - low) * 18) / (HISTORY_HEIGHT - 72));
  return {
    marginLeft: 40, marginRight: 52, marginTop: 16, marginBottom: 48,
    x: {
      domain: [FIRST_STATEMENT, 0], ticks: [-12, -9, -6, -3, 0], tickFormat: (value: number) => String(-value),
      label: "Statements before the latest", labelAnchor: "center", labelArrow: "none",
    },
    y: { domain: [low, high], ticks: 4, grid: true, label: null },
    marks: [
      ...lines.flatMap(({ points }, i) => [
        Plot.line(points, { x: "statement", y: "scaled", stroke: "var(--ink)", strokeWidth: 1.5, strokeDasharray: DASHES[i] }),
        Plot.dot(points.filter((point) => point.scaled !== null), { x: "statement", y: "scaled", r: 1.75, fill: "var(--ink)" }),
      ]),
      Plot.text(places, { x: "statement", y: "y", text: "name", textAnchor: "start", dx: 8, fill: "var(--ink)", stroke: "var(--surface)", strokeWidth: 4 }),
    ],
  };
};
