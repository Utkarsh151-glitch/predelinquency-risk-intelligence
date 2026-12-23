/** Dots with 95% intervals, one row per model. Plain SVG with no hooks, so the build can draw it for link previews too. */
import { ModelShape } from "../components/ModelMarker";
import { decimal, range } from "../data/format";
import { MODEL_NAMES } from "../data/models";
import type { Estimate, ModelId } from "../data/schema";
import { niceAxis } from "./scale";

export interface IntervalRow {
  model: ModelId;
  estimate: Estimate;
  /** For example "tie". */
  note?: string;
}

interface Props {
  rows: IntervalRow[];
  width: number;
  axisTitle: string;
  format?: (value: number) => string;
  tick?: (value: number, digits: number) => string;
  /** For small multiples: the axis title moves to the top, where it also names the chart. */
  compact?: boolean;
  /** Marks zero and names both sides of it, for differences. */
  sides?: { below: string; above: string };
}

const NARROW = 560;
const CAP = 5;

export function describeIntervals(rows: IntervalRow[], format = (value: number) => decimal(value)) {
  return rows
    .map(({ model, estimate, note }) =>
      `${MODEL_NAMES[model]} ${format(estimate.value)}, 95% interval ${range(estimate.interval, format)}${note ? `, ${note}` : ""}`)
    .join(". ");
}

export function IntervalChart({ rows, width, axisTitle, format = (value) => decimal(value), tick = decimal, compact = false, sides }: Props) {
  const narrow = compact || width < NARROW;
  const rowHeight = compact ? 50 : narrow ? 64 : 52;
  const left = narrow ? 1 : 128;
  const right = width - (narrow ? 1 : 176);
  const top = compact ? 32 : sides ? 28 : 8;
  const bottom = top + rows.length * rowHeight;
  const height = bottom + (compact ? 28 : 52);

  const values = rows.flatMap(({ estimate }) => [estimate.value, ...estimate.interval]);
  const axis = niceAxis(sides ? [...values, 0] : values, narrow ? 3 : 5);
  const [low, high] = axis.domain;
  const x = (value: number) => left + ((value - low) / (high - low)) * (right - left);
  const anchor = (i: number) => (!narrow ? "middle" : i === 0 ? "start" : i === axis.ticks.length - 1 ? "end" : "middle");

  return (
    <svg
      role="img"
      aria-label={`${axisTitle}. ${describeIntervals(rows, format)}`}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fontFamily="var(--sans)"
      fontSize={14}
      style={{ display: "block" }}
    >
      {axis.ticks.map((at, i) => (
        <g key={at}>
          <line x1={x(at)} x2={x(at)} y1={top} y2={bottom} stroke={sides && at === 0 ? "var(--ink)" : "var(--rule)"} />
          <text x={x(at)} y={bottom + 20} textAnchor={anchor(i)} fill="var(--muted)" fontFamily="var(--mono)">
            {tick(at, axis.digits)}
          </text>
        </g>
      ))}
      {sides && (
        <g fill="var(--muted)">
          <text x={x(0) - 10} y={16} textAnchor="end">{sides.below}</text>
          <text x={x(0) + 10} y={16}>{sides.above}</text>
        </g>
      )}
      {rows.map(({ model, estimate, note }, i) => {
        const start = top + i * rowHeight;
        const y = start + (compact ? 36 : narrow ? 44 : rowHeight / 2);
        const [from, to] = estimate.interval.map(x) as [number, number];
        const value = format(estimate.value);
        const interval = range(estimate.interval, format);
        return (
          <g key={model}>
            <path
              d={`M${from} ${y}H${to}M${from} ${y - CAP}V${y + CAP}M${to} ${y - CAP}V${y + CAP}`}
              stroke={`var(--${model})`}
              strokeWidth={2}
              fill="none"
            />
            <ModelShape model={model} x={x(estimate.value)} y={y} size={14} />
            {narrow ? (
              <text x={left} y={start + (compact ? 19 : 22)} fill="var(--ink)" stroke="var(--surface)" strokeWidth={5} paintOrder="stroke">
                {MODEL_NAMES[model]}{" "}
                <tspan fontFamily="var(--mono)">{value}</tspan>
                {note && <tspan fontWeight={600}> {note}</tspan>}
                <tspan dx={8} fill="var(--muted)" fontSize={13}>{interval}</tspan>
              </text>
            ) : (
              <>
                <text x={0} y={y + 5} fill="var(--ink)" fontSize={16}>{MODEL_NAMES[model]}</text>
                <text x={right + 20} y={y - 3} fill="var(--ink)" fontSize={16}>
                  <tspan fontFamily="var(--mono)">{value}</tspan>
                  {note && <tspan fontWeight={600}> {note}</tspan>}
                </text>
                <text x={right + 20} y={y + 15} fill="var(--muted)" fontSize={13}>{interval}</text>
              </>
            )}
          </g>
        );
      })}
      <line x1={left} x2={right} y1={bottom} y2={bottom} stroke="var(--axis)" />
      <text x={left} y={compact ? 16 : bottom + 44} fill={compact ? "var(--ink)" : "var(--muted)"} fontWeight={compact ? 600 : 400}>
        {axisTitle}
      </text>
    </svg>
  );
}
