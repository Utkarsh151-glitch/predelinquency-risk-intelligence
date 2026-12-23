/** Observable Plot charts, as functions of the checked data. */
import { MODEL_IDS, type Site } from "../data/schema";
import type { DrawPlot } from "./PlotChart";

const SYMBOLS = { lightgbm: "circle", gru: "square", ensemble: "diamond" } as const;

const percentAxis = { domain: [0, 1], ticks: 5, tickFormat: (value: number) => `${Math.round(value * 100)}%`, labelArrow: "none" } as const;

/** The measured curve, through the points for the riskiest 4% and 10%, which the published grid is too coarse to hit. */
export function rocPoints({ curves }: Site, id: (typeof MODEL_IDS)[number]) {
  const grid = curves.false_positive_rate.map((x, i) => ({ x, y: curves[id].tpr[i]! }));
  const top = curves[id].top.map(({ false_positive_rate: x, recall: y }) => ({ x, y }));
  return [{ x: 0, y: 0 }, ...grid, ...top].sort((a, b) => a.x - b.x || a.y - b.y);
}

export const drawRoc = (site: Site): DrawPlot => (Plot) => ({
  marginLeft: 56,
  marginBottom: 48,
  marginTop: 32,
  x: { ...percentAxis, label: "Non-defaulters flagged by mistake", labelAnchor: "center" },
  y: { ...percentAxis, label: "Defaulters found", grid: true },
  marks: [
    Plot.line([[0, 0], [1, 1]], { stroke: "var(--axis)", strokeDasharray: "4 4" }),
    Plot.text([{ x: 0.62, y: 0.55 }], { x: "x", y: "y", text: () => "Guessing", textAnchor: "start", dy: 6, fill: "var(--muted)" }),
    ...MODEL_IDS.map((id) => Plot.line(rocPoints(site, id), { x: "x", y: "y", stroke: `var(--${id})`, strokeWidth: 2 })),
    ...MODEL_IDS.map((id) =>
      Plot.dot(site.curves[id].top, {
        x: "false_positive_rate", y: "recall", symbol: SYMBOLS[id], fill: `var(--${id})`, stroke: "var(--surface)", r: 5,
      })),
    Plot.text(site.curves.lightgbm.top, {
      x: "false_positive_rate", y: "recall", text: (d: { share: number }) => `riskiest ${d.share * 100}%`,
      textAnchor: "start", dx: 12, fill: "var(--ink)", stroke: "var(--surface)", strokeWidth: 5,
    }),
  ],
});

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
