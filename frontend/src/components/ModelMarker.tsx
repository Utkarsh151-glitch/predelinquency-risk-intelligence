import type { ModelId } from "../data/schema";

/** Each model has its own shape as well as its own colour, so it can be told apart without colour. */
export function ModelShape({ model, x = 0, y = 0, size = 12 }: { model: ModelId; x?: number; y?: number; size?: number }) {
  const r = size / 2;
  const fill = `var(--${model})`;
  if (model === "lightgbm") return <circle cx={x} cy={y} r={r} fill={fill} />;
  if (model === "gru") return <rect x={x - r * 0.9} y={y - r * 0.9} width={size * 0.9} height={size * 0.9} fill={fill} />;
  const d = r * 1.2;
  return <path d={`M${x} ${y - d}L${x + d} ${y}L${x} ${y + d}L${x - d} ${y}Z`} fill={fill} />;
}

export function ModelMarker({ model }: { model: ModelId }) {
  return (
    <svg className="model-marker" width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true">
      <ModelShape model={model} />
    </svg>
  );
}
