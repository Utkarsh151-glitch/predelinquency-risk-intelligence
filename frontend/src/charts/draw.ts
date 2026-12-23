/** Observable Plot charts, as functions of the checked data. */
import { MODEL_IDS, type ModelId, type Site } from "../data/schema";
import type { DrawPlot, PlotLibrary } from "./PlotChart";

const SYMBOLS = { lightgbm: "circle", gru: "square", ensemble: "diamond" } as const;

const percentTick = (value: number) => `${Math.round(value * 100)}%`;

/** The measured curve, through the points for the riskiest 4% and 10%, which the published grid is too coarse to hit. */
export function rocPoints({ curves }: Site, id: ModelId) {
  const grid = curves.false_positive_rate.map((x, i) => ({ x, y: curves[id].tpr[i]! }));
  const top = curves[id].top.map(({ false_positive_rate: x, recall: y }) => ({ x, y }));
  return [{ x: 0, y: 0 }, ...grid, ...top].sort((a, b) => a.x - b.x || a.y - b.y);
}

/** True if no two models are more than 2 percentage points apart anywhere from 1% false alarms onwards. */
export function rocCurvesOverlap({ curves }: Site): boolean {
  return curves.false_positive_rate.every((x, i) => {
    const heights = MODEL_IDS.map((id) => curves[id].tpr[i]!);
    return x < 0.01 || Math.max(...heights) - Math.min(...heights) <= 0.02;
  });
}

export type RocView = "full" | "zoomed";
const ROC_VIEWS = {
  full: { x: [0, 1], y: [0, 1] },
  zoomed: { x: [0, 0.2], y: [0.7, 1] }, // the bend, where the curves are furthest apart
};

export const drawRoc = (site: Site, view: RocView = "full"): DrawPlot => (Plot) => {
  const { x, y } = ROC_VIEWS[view];
  const axis = { ticks: 5, tickFormat: percentTick, labelArrow: "none" } as const;
  const full = view === "full";
  return {
    marginLeft: 56,
    marginBottom: 48,
    marginTop: 32,
    x: { ...axis, domain: x, label: "Non-defaulters flagged by mistake", labelAnchor: "center" },
    y: { ...axis, domain: y, label: "Defaulters found", grid: true },
    marks: [
      ...MODEL_IDS.map((id) =>
        Plot.line(rocPoints(site, id), { x: "x", y: "y", stroke: `var(--${id})`, strokeWidth: 2, clip: !full })),
      ...(full ? rocLandmarks(Plot, site) : []),
    ],
  };
};

/** What only fits on the full range: the line for guessing, the riskiest 4% and 10%, and a note if the lines hide each other. */
const rocLandmarks = (Plot: PlotLibrary, site: Site) => [
  Plot.line([[0, 0], [1, 1]], { stroke: "var(--axis)", strokeDasharray: "4 4" }),
  Plot.text([{ x: 0.62, y: 0.55 }], { x: "x", y: "y", text: () => "Guessing", textAnchor: "start", dy: 6, fill: "var(--muted)" }),
  ...MODEL_IDS.map((id) =>
    Plot.dot(site.curves[id].top, {
      x: "false_positive_rate", y: "recall", symbol: SYMBOLS[id], fill: `var(--${id})`, stroke: "var(--surface)", r: 5,
    })),
  Plot.text(site.curves.lightgbm.top, {
    x: "false_positive_rate", y: "recall", text: (d: { share: number }) => `riskiest ${d.share * 100}%`,
    textAnchor: "start", dx: 12, fill: "var(--ink)", stroke: "var(--surface)", strokeWidth: 5,
  }),
  Plot.text(rocCurvesOverlap(site) ? [{ x: 1, y: 0.22 }] : [], {
    x: "x", y: "y", text: () => "The three curves overlap\nalmost exactly; zoom in to\nsee the differences",
    textAnchor: "end", lineHeight: 1.35, fill: "var(--ink)", stroke: "var(--surface)", strokeWidth: 5,
  }),
];

/** Neutral bars, because they show feature groups and not models. */
export const drawGroups = (site: Site): DrawPlot => (Plot) => {
  const groups = site.drivers.groups.filter((group) => group.top.length > 0);
  return {
    marginLeft: 92,
    marginRight: 48,
    marginBottom: 48,
    x: { label: "Mean absolute SHAP value, log-odds", labelAnchor: "center", labelArrow: "none", ticks: 4, grid: true },
    y: { domain: groups.map((group) => group.name), label: null, tickSize: 0, padding: 0.35 },
    marks: [
      Plot.barX(groups, { x: "mean_abs_shap", y: "name", fill: "var(--muted)" }),
      Plot.text(groups, {
        x: "mean_abs_shap", y: "name", text: (d: { mean_abs_shap: number }) => d.mean_abs_shap.toFixed(2),
        textAnchor: "start", dx: 8, fill: "var(--ink)", fontFamily: "var(--mono)",
      }),
      Plot.ruleX([0], { stroke: "var(--axis)" }),
    ],
  };
};
