/** Turns monthly statements into the inputs of the two models. Has to match ml/amex/features.py and sequences.py exactly. */

export const STEPS = 13;

/** One row per statement, oldest first: the numeric features, then the categorical codes. NaN means missing. */
export interface History {
  values: Float32Array;
  /** Days since 1970 of each statement. */
  days: Int32Array;
}

/** Everything the scaling of the GRU's inputs learned from the training split. */
export interface Preprocess {
  numeric: string[];
  flags: string[];
  time: [string, string];
  scale: Record<string, [mean: number, sd: number]>;
  clip_sd: number;
}

const STATISTICS = 6;

/** Last, mean, standard deviation, minimum, maximum and last minus first of every numeric feature, and so on. */
export function aggregate({ values, days }: History, numeric: number, categorical: number): Float32Array {
  const rows = days.length;
  const width = numeric + categorical;
  const out = new Float32Array(numeric * STATISTICS + categorical * 2 + 1);
  const at = (row: number, column: number) => values[row * width + column]!;

  for (let column = 0; column < numeric; column++) {
    let [count, sum, min, max] = [0, 0, Infinity, -Infinity];
    for (let row = 0; row < rows; row++) {
      const value = at(row, column);
      if (Number.isNaN(value)) continue;
      count++;
      sum += value;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    const mean = sum / count;
    let squares = 0;
    for (let row = 0; row < rows; row++) {
      const value = at(row, column);
      if (!Number.isNaN(value)) squares += (value - mean) ** 2;
    }
    const last = at(rows - 1, column);
    out.set(
      [last, mean, count > 1 ? Math.sqrt(squares / (count - 1)) : NaN, count ? min : NaN, count ? max : NaN, last - at(0, column)],
      column * STATISTICS,
    );
  }

  const start = numeric * STATISTICS;
  for (let i = 0; i < categorical; i++) {
    const seen = new Set<number>();
    for (let row = 0; row < rows; row++) seen.add(at(row, numeric + i));
    seen.delete(NaN);
    out[start + i] = at(rows - 1, numeric + i) + 1; // LightGBM reads negative categories as missing
    out[start + categorical + i] = seen.size;
  }
  out[out.length - 1] = rows;
  return out;
}

/** Rounds to half precision, ties to even, because the GRU was trained on float16 inputs. */
export function toHalf(value: number): number {
  const size = Math.abs(value);
  if (size === 0 || Number.isNaN(size)) return value;
  const unit = 2 ** (Math.max(Math.floor(Math.log2(size)), -14) - 10);
  const steps = size / unit;
  const below = Math.floor(steps);
  const rest = steps - below;
  return Math.sign(value) * (rest > 0.5 || (rest === 0.5 && below % 2 === 1) ? below + 1 : below) * unit;
}

const MISSING_CODE = 1;
const CODE_SHIFT = 3; // 0 is padding, 1 is missing, then the codes from -1 upwards

/** The GRU's input: 13 steps, padded at the start. */
export function sequence({ values, days }: History, numeric: string[], categorical: number, prep: Preprocess) {
  const rows = days.length;
  const width = numeric.length + categorical;
  const position = new Map(numeric.map((name, i) => [name, i]));
  const channels = prep.numeric.length + prep.flags.length + prep.time.length;
  const x = new Float32Array(STEPS * channels);
  const codes = new BigInt64Array(STEPS * categorical);

  const f = Math.fround; // Python did this arithmetic in float32
  const scaled = (value: number, name: string) => {
    if (Number.isNaN(value)) return 0;
    const [mean, sd] = prep.scale[name]!;
    const z = f(f(value - f(mean)) * f(1 / f(sd)));
    return toHalf(Math.min(Math.max(z, -prep.clip_sd), prep.clip_sd));
  };

  for (let row = 0; row < rows; row++) {
    const step = STEPS - rows + row;
    const at = (name: string) => values[row * width + position.get(name)!]!;
    x.set(
      [
        ...prep.numeric.map((name) => scaled(at(name), name)),
        ...prep.flags.map((name) => (Number.isNaN(at(name)) ? 1 : 0)),
        scaled(row ? days[row]! - days[row - 1]! : NaN, prep.time[0]),
        scaled(rows - row, prep.time[1]),
      ],
      step * channels,
    );
    for (let i = 0; i < categorical; i++) {
      const code = values[row * width + numeric.length + i]!;
      codes[step * categorical + i] = BigInt(Number.isNaN(code) ? MISSING_CODE : code + CODE_SHIFT);
    }
  }
  return { x, codes, channels };
}
