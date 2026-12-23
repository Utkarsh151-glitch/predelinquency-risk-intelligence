/** Observable Plot charts, as functions of the checked data. */
import { MODEL_IDS, type ModelId, type Site } from "../data/schema";
import { hasCustomers, misses, type CalibratedModel } from "../data/headings";
import type { DrawPlot, PlotLibrary } from "./PlotChart";

const SYMBOLS = { lightgbm: "circle", gru: "square", ensemble: "diamond" } as const;

const percentTick = (value: number) => `${Math.round(value * 100)}%`;
const thousands = (value: number) => (value === 0 ? "0" : `${value / 1000}k`);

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

export interface Bar {
  name: string;
  value: number;
  /** Drawn in the text colour, for the bar the heading is about. */
  strong?: boolean;
  /** Leaves a gap above, to separate groups. */
  apart?: boolean;
}
interface BarOptions {
  axis: string;
  format: (value: number) => string;
  tick?: (value: number) => string;
  marginLeft: number;
}

/** Horizontal bars from zero, in the order given. Neutral, because the model colours mean models. */
export const drawBars = (bars: Bar[], { axis, format, tick, marginLeft }: BarOptions): DrawPlot => (Plot) => ({
  marginLeft,
  marginRight: 56,
  marginTop: 8,
  marginBottom: 48,
  x: { label: axis, labelAnchor: "center", labelArrow: "none", ticks: 4, grid: true, ...(tick && { tickFormat: tick }) },
  y: {
    domain: bars.flatMap(({ name, apart }) => (apart ? [`before ${name}`, name] : [name])),
    tickFormat: (name: string) => (name.startsWith("before ") ? "" : name),
    label: null, tickSize: 0, padding: 0.3,
  },
  marks: [
    Plot.barX(bars, { x: "value", y: "name", fill: (bar: Bar) => (bar.strong ? "var(--ink)" : "var(--muted)") }),
    Plot.text(bars, {
      x: "value", y: "name", text: (bar: Bar) => format(bar.value), textAnchor: "start", dx: 8, fill: "var(--ink)",
      fontFamily: "var(--mono)",
    }),
    Plot.ruleX([0], { stroke: "var(--axis)" }),
  ],
});

const CALIBRATION_MARGINS = { marginLeft: 56, marginRight: 24 };
const probabilityAxis = {
  domain: [0, 1], ticks: 5, tickFormat: percentTick, labelAnchor: "center", labelArrow: "none",
} as const;

/** 95% intervals with end caps, which stay visible next to a small mark. */
function whiskers<Row extends { interval: [number, number] }>(
  Plot: PlotLibrary, rows: Row[], x: keyof Row & string, stroke: string,
) {
  const cap = { x, stroke, symbol: { draw: (path: { moveTo(x: number, y: number): void; lineTo(x: number, y: number): void }, size: number) => {
    const half = Math.sqrt(size);
    path.moveTo(-half, 0);
    path.lineTo(half, 0);
  } }, r: 3, strokeWidth: 1.5 };
  return [
    Plot.ruleX(rows, { x, y1: (d: Row) => d.interval[0], y2: (d: Row) => d.interval[1], stroke, strokeWidth: 1.5 }),
    ...[0, 1].map((end) => Plot.dot(rows, { ...cap, y: (d: Row) => d.interval[end]! })),
  ];
}

/** Observed default rate against the average predicted risk in each bin, with the line of perfect calibration. */
export const drawReliability = (site: Site, model: CalibratedModel): DrawPlot => (Plot) => {
  const bins = site.calibration[model].filter(hasCustomers);
  const colour = `var(--${model})`;
  return {
    ...CALIBRATION_MARGINS,
    marginTop: 32,
    marginBottom: 32,
    x: { ...probabilityAxis, label: null },
    y: { ...probabilityAxis, label: "Customers who defaulted", labelAnchor: "top", grid: true },
    marks: [
      Plot.line([[0, 0], [1, 1]], { stroke: "var(--axis)", strokeDasharray: "4 4" }),
      Plot.text([[0.3, 0.3]], {
        text: () => "Perfect", textAnchor: "end", dx: -10, dy: -8, fill: "var(--muted)", stroke: "var(--surface)", strokeWidth: 5,
      }),
      ...whiskers(Plot, bins, "predicted", colour),
      Plot.dot(bins, { x: "predicted", y: "observed", symbol: SYMBOLS[model], fill: colour, r: 3 }),
      Plot.text(bins.filter(misses), {
        x: "predicted", y: "observed", text: () => "misses", textAnchor: "start", dx: 12, dy: 10,
        fill: "var(--ink)", stroke: "var(--surface)", strokeWidth: 5,
      }),
    ],
  };
};

/** How many customers fall into each bin. It shares the axis of the reliability diagram above it. */
export const drawBinSizes = (site: Site, model: CalibratedModel): DrawPlot => (Plot) => ({
  ...CALIBRATION_MARGINS,
  marginTop: 32,
  marginBottom: 48,
  x: { ...probabilityAxis, label: "Predicted risk, relative to this subsampled dataset" },
  y: { label: "Customers", labelArrow: "none", ticks: 3, tickFormat: thousands, grid: true },
  marks: [
    Plot.rectY(site.calibration[model], { x1: "from", x2: "to", y: "customers", fill: "var(--muted)", inset: 1 }),
    Plot.ruleY([0], { stroke: "var(--axis)" }),
  ],
});

const HISTORY_MARGINS = { marginLeft: 56, marginRight: 16, marginTop: 32 };
type Bucket = Site["dataset"]["statements_per_customer"][number];

/** Bars and dots share the same horizontal positions, so the two charts read as one. */
export const drawHistoryLengths = (site: Site): DrawPlot => (Plot) => {
  const buckets = site.dataset.statements_per_customer;
  const largest = buckets.reduce((a, b) => (b.customers > a.customers ? b : a));
  return {
    ...HISTORY_MARGINS,
    marginBottom: 32,
    x: { type: "band", label: null, tickSize: 0 },
    y: { label: "Customers", labelArrow: "none", ticks: 4, tickFormat: thousands, grid: true },
    marks: [
      Plot.barY(buckets, { x: "statements", y: "customers", fill: "var(--muted)" }),
      Plot.text([largest], {
        x: "statements", y: "customers", dy: -10, fill: "var(--ink)",
        text: (d: Bucket) => percentTick(d.customers / site.dataset.customers),
      }),
      Plot.ruleY([0], { stroke: "var(--axis)" }),
    ],
  };
};

export const drawHistoryRates = (site: Site): DrawPlot => (Plot) => {
  const buckets = site.dataset.statements_per_customer;
  return {
    ...HISTORY_MARGINS,
    marginBottom: 48,
    x: { type: "band", label: "Number of monthly statements", labelAnchor: "center", labelArrow: "none", tickSize: 0 },
    y: {
      label: "Customers who defaulted", labelArrow: "none", ticks: 4, tickFormat: percentTick, grid: true, zero: true,
    },
    marks: [
      ...whiskers(Plot, buckets, "statements", "var(--ink)"),
      Plot.dot(buckets, { x: "statements", y: "default_rate", fill: "var(--ink)", r: 3 }),
      Plot.ruleY([0], { stroke: "var(--axis)" }),
    ],
  };
};

/** One full-width bar per row: the share that defaulted, and the rest. */
export const drawShares = (rows: { name: string; value: number }[]): DrawPlot => (Plot, width) => ({
  marginLeft: 8,
  marginRight: 24,
  marginTop: 0,
  marginBottom: 48,
  x: { ...probabilityAxis, label: "Share of customers" },
  y: { axis: null, domain: rows.map((row) => row.name), paddingInner: 0.6, paddingOuter: 0.4 },
  marks: [
    Plot.barX(rows, { x1: 0, x2: 1, y: "name", fill: "var(--panel)", stroke: "var(--axis)" }),
    Plot.barX(rows, { x1: 0, x2: "value", y: "name", fill: "var(--ink)" }),
    Plot.text(rows, {
      x: 0, y: "name", dy: -36, textAnchor: "start", fill: "var(--ink)", lineWidth: width / 14,
      text: (row: { name: string; value: number }) => `${row.name}: ${(row.value * 100).toFixed(1)}% defaulted`,
    }),
  ],
});
