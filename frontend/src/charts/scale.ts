export interface Axis {
  domain: [number, number];
  ticks: number[];
  digits: number;
}

/** A readable axis that covers all values, with steps of 1, 2 or 5. */
export function niceAxis(values: number[], count = 5): Axis {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const rough = (high - low) / count || Math.abs(high) / count || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 5].find((m) => m * power >= rough * 0.999) ?? 10);
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const first = Math.floor(low / step + 1e-9);
  const last = Math.ceil(high / step - 1e-9);
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(digits)));
  return { domain: [ticks[0]!, ticks.at(-1)!], ticks, digits };
}
