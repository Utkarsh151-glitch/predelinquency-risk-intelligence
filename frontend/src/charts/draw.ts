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

/** Precision at each measured recall, through the points for the riskiest 4% and 10%. */
export function prPoints({ curves }: Site, id: ModelId) {
  const grid = curves.recall.map((x, i) => ({ x, y: curves[id].precision[i]! }));
  const top = curves[id].top.map(({ recall: x, precision: y }) => ({ x, y }));
  return [...grid, ...top].sort((a, b) => a.x - b.x);
}

const OVERLAP = 0.02;

/** True if no two models are more than 2 percentage points apart. The ROC curve counts from 1% false alarms onwards. */
export function curvesOverlap({ curves }: Site, curve: Curve): boolean {
  const [axis, height] = curve === "roc" ? ([curves.false_positive_rate, "tpr"] as const) : ([curves.recall, "precision"] as const);
  return axis.every((x, i) => {
    const heights = MODEL_IDS.map((id) => curves[id][height][i]!);
    return (curve === "roc" && x < 0.01) || Math.max(...heights) - Math.min(...heights) <= OVERLAP;
  });
}

export type Curve = "roc" | "pr";
export type CurveView = "full" | "zoomed";

/** The zoomed views show the bend, where the curves are easiest to tell apart. */
const CURVES = {
  roc: {
    points: rocPoints,
    x: { label: "Non-defaulters flagged by mistake", full: [0, 1], zoomed: [0, 0.2] },
    y: { label: "Defaulters found", full: [0, 1], zoomed: [0.7, 1] },
    top: { x: "false_positive_rate", y: "recall" },
    note: { x: 1, y: 0.22, anchor: "end" },
  },
  pr: {
    points: prPoints,
    x: { label: "Defaulters found (recall)", full: [0, 1], zoomed: [0.6, 1] },
    y: { label: "Flagged customers who defaulted (precision)", full: [0, 1], zoomed: [0.6, 1] },
    top: { x: "recall", y: "precision" },
    note: { x: 0.04, y: 0.55, anchor: "start" },
  },
} as const;

export const drawCurve = (site: Site, curve: Curve, view: CurveView = "full"): DrawPlot => (Plot) => {
  const { points, x, y } = CURVES[curve];
  const axis = { ticks: 5, tickFormat: percentTick, labelArrow: "none" } as const;
  const full = view === "full";
  return {
    marginLeft: 56,
    marginRight: 24,
    marginBottom: 48,
    marginTop: 32,
    x: { ...axis, domain: x[view], label: x.label, labelAnchor: "center" },
    y: { ...axis, domain: y[view], label: y.label, grid: true },
    marks: [
      ...(full ? guessing(Plot, site, curve) : []),
      ...MODEL_IDS.map((id) =>
        Plot.line(points(site, id), { x: "x", y: "y", stroke: `var(--${id})`, strokeWidth: 2, clip: !full })),
      ...(full ? landmarks(Plot, site, curve) : []),
    ],
  };
};

/** What a model without any skill would score. */
function guessing(Plot: PlotLibrary, site: Site, curve: Curve) {
  const rate = site.evaluation.default_rate;
  const [line, label] =
    curve === "roc" ? [[[0, 0], [1, 1]], { x: 0.62, y: 0.55 }] : [[[0, rate], [1, rate]], { x: 0.04, y: rate - 0.05 }];
  return [
    Plot.line(line as [number, number][], { stroke: "var(--axis)", strokeDasharray: "4 4" }),
    Plot.text([label as { x: number; y: number }], {
      x: "x", y: "y", text: () => "Guessing", textAnchor: "start", dy: curve === "roc" ? 6 : 0, fill: "var(--muted)",
      stroke: "var(--surface)", strokeWidth: 5,
    }),
  ];
}

/** The riskiest 4% and 10%, and a note if the lines hide each other. */
function landmarks(Plot: PlotLibrary, site: Site, curve: Curve) {
  const { top, note } = CURVES[curve];
  const halo = { stroke: "var(--surface)", strokeWidth: 5 };
  return [
    ...MODEL_IDS.map((id) =>
      Plot.dot(site.curves[id].top, {
        ...top, symbol: SYMBOLS[id], fill: `var(--${id})`, stroke: "var(--surface)", r: 5,
      })),
    // On the precision-recall curve the marks are close together, so one label goes below the line and one above.
    ...site.curves.lightgbm.top.map((mark, i) =>
      Plot.text([mark], {
        ...top, text: () => `riskiest ${mark.share * 100}%`, fill: "var(--ink)", ...halo,
        ...(curve === "roc"
          ? { textAnchor: "start" as const, dx: 12 }
          : i === 0 ? { textAnchor: "middle" as const, dy: 20 } : { textAnchor: "start" as const, dx: 6, dy: -14 }),
      })),
    Plot.text(curvesOverlap(site, curve) ? [note] : [], {
      x: "x", y: "y", text: () => "The three curves overlap\nalmost exactly; zoom in to\nsee the differences",
      textAnchor: note.anchor, lineHeight: 1.35, fill: "var(--ink)", ...halo,
    }),
  ];
}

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
