/** The three models, as in app/scoring.py. Runs in Node only: the model files never reach a browser. */
import * as ort from "onnxruntime-web/wasm";
import { aggregate, sequence, STEPS, type History, type Preprocess } from "./features";
import { rawScore, shapValues, type Tree } from "./trees";

type Curve = [x: number[], y: number[]];
export type Model = "lightgbm" | "gru" | "ensemble";
export type Band = "LOW" | "MEDIUM" | "HIGH";
export const MODELS: Model[] = ["lightgbm", "gru", "ensemble"];

/** meta.json, written by ml/amex/serving_export.py. */
export interface Meta {
  numeric: string[];
  categorical: string[];
  prep: Preprocess;
  /** The GRU's share of the blend. */
  weight: number;
  percentiles: Record<Model, Curve>;
  calibration: Record<"lightgbm" | "ensemble", Curve>;
  cutoffs: { medium: number; high: number };
  /** The feature group of every LightGBM feature. */
  groups: string[];
  group_names: string[];
  features: { name: string; group: string; limits: [number, number] }[];
  sliders: string[];
  /** Statements of each illustrative customer. */
  counts: number[];
}

export interface ModelScore {
  /** Probability of default, relative to the subsampled dataset. */
  probability: number;
  band: Band;
  /** Share of validation customers with a lower score. */
  percentile: number;
}
export interface Result {
  scores: Record<Model, ModelScore>;
  /** How far each feature group moved LightGBM's score (SHAP, log-odds), in the order of group_names. */
  reasons: number[];
}

/** Straight lines between the points, flat outside them, like numpy.interp. */
export function interpolate(value: number, [xs, ys]: Curve): number {
  let low = 0;
  let high = xs.length - 1;
  if (value <= xs[low]!) return ys[low]!;
  if (value >= xs[high]!) return ys[high]!;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (xs[middle]! <= value) low = middle;
    else high = middle;
  }
  return ys[low]! + ((ys[high]! - ys[low]!) / (xs[high]! - xs[low]!)) * (value - xs[low]!);
}

/** The same rule as risk_level() in app/config.py: a score exactly on a cut-off belongs to the higher band. */
export const bandOf = (probability: number, { medium, high }: Meta["cutoffs"]): Band =>
  probability >= high ? "HIGH" : probability >= medium ? "MEDIUM" : "LOW";

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export class Scorer {
  constructor(
    readonly meta: Meta,
    private readonly trees: Tree[],
    private readonly gru: ort.InferenceSession[],
  ) {}

  /** The inputs of both models, which the parity test compares with Python. */
  inputs(history: History) {
    const { numeric, categorical, prep } = this.meta;
    return {
      features: aggregate(history, numeric.length, categorical.length),
      ...sequence(history, numeric, categorical.length, prep),
    };
  }

  async score(history: History): Promise<Result> {
    const { meta } = this;
    const { features, x, codes, channels } = this.inputs(history);
    const lightgbm = sigmoid(rawScore(this.trees, features));
    const gru = await this.scoreSequence(x, codes, channels, history.days.length);
    const blend =
      (1 - meta.weight) * interpolate(lightgbm, meta.percentiles.lightgbm) +
      meta.weight * interpolate(gru, meta.percentiles.gru);

    const result = (probability: number, percentile: number): ModelScore => ({
      probability, percentile, band: bandOf(probability, meta.cutoffs),
    });
    const totals = new Map(meta.group_names.map((name) => [name, 0]));
    shapValues(this.trees, features).forEach((value, i) => {
      const group = meta.groups[i]!;
      totals.set(group, totals.get(group)! + value);
    });
    return {
      scores: {
        lightgbm: result(interpolate(lightgbm, meta.calibration.lightgbm), interpolate(lightgbm, meta.percentiles.lightgbm)),
        gru: result(gru, interpolate(gru, meta.percentiles.gru)),
        ensemble: result(interpolate(blend, meta.calibration.ensemble), interpolate(blend, meta.percentiles.ensemble)),
      },
      reasons: [...totals.values()],
    };
  }

  /** The average probability of the two training runs. */
  private async scoreSequence(x: Float32Array, codes: BigInt64Array, channels: number, rows: number): Promise<number> {
    const input = {
      x: new ort.Tensor("float32", x, [1, STEPS, channels]),
      c: new ort.Tensor("int64", codes, [1, STEPS, codes.length / STEPS]),
      length: new ort.Tensor("int64", BigInt64Array.of(BigInt(rows)), [1]),
    };
    let sum = 0;
    for (const session of this.gru) {
      const [output] = Object.values(await session.run(input));
      sum += sigmoid((output!.data as Float32Array)[0]!);
    }
    return sum / this.gru.length;
  }
}
