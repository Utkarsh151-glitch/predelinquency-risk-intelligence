/** Reads a LightGBM text model, scores a customer and explains the score with TreeSHAP. */

export interface Tree {
  feature: Int32Array;
  threshold: Float64Array;
  decision: Uint8Array;
  left: Int32Array;
  right: Int32Array;
  leaf: Float64Array;
  leafCount: Float64Array;
  nodeCount: Float64Array;
  categoryStart: Int32Array;
  categoryBits: Uint32Array;
}

export function parseTrees(text: string): Tree[] {
  return text.split("\nTree=").slice(1).map((block) => {
    const fields = new Map<string, string>();
    for (const line of block.split("\n")) {
      const at = line.indexOf("=");
      if (at > 0) fields.set(line.slice(0, at), line.slice(at + 1));
      if (line.startsWith("shrinkage")) break;
    }
    const numbers = (key: string) =>
      (fields.get(key) || "").split(" ").filter(Boolean).map((v) => (v === "inf" ? Infinity : v === "-inf" ? -Infinity : Number(v)));
    const leaf = numbers("leaf_value");
    if (leaf.length === 0 || leaf.some(Number.isNaN)) throw new Error("Not a LightGBM text model");
    return {
      feature: Int32Array.from(numbers("split_feature")),
      threshold: Float64Array.from(numbers("threshold")),
      decision: Uint8Array.from(numbers("decision_type")),
      left: Int32Array.from(numbers("left_child")),
      right: Int32Array.from(numbers("right_child")),
      leaf: Float64Array.from(leaf),
      leafCount: Float64Array.from(numbers("leaf_count")),
      nodeCount: Float64Array.from(numbers("internal_count")),
      categoryStart: Int32Array.from(numbers("cat_boundaries")),
      categoryBits: Uint32Array.from(numbers("cat_threshold")),
    };
  });
}

const CATEGORICAL = 1;
const DEFAULT_LEFT = 2;
const ZERO_IS_MISSING = 1;
const NAN_IS_MISSING = 2;

/** LightGBM's own rules for categories and missing values, for one split. */
function goesLeft(tree: Tree, node: number, x: Float32Array): boolean {
  let value = x[tree.feature[node]!]!;
  const decision = tree.decision[node]!;
  const threshold = tree.threshold[node]!;
  if (decision & CATEGORICAL) {
    if (Number.isNaN(value) || value <= -1) return false;
    const category = Math.trunc(value);
    const start = tree.categoryStart[threshold]!;
    const word = category >> 5;
    return word < tree.categoryStart[threshold + 1]! - start && ((tree.categoryBits[start + word]! >>> (category & 31)) & 1) === 1;
  }
  const missing = (decision >> 2) & 3;
  if (Number.isNaN(value) && missing !== NAN_IS_MISSING) value = 0;
  if ((missing === ZERO_IS_MISSING && Math.abs(value) <= 1e-35) || (missing === NAN_IS_MISSING && Number.isNaN(value)))
    return (decision & DEFAULT_LEFT) !== 0;
  return value <= threshold;
}

/** The score in log-odds. Leaves are numbered -1, -2, … in the child arrays. */
export function rawScore(trees: Tree[], x: Float32Array): number {
  let sum = 0;
  for (const tree of trees) {
    let node = tree.feature.length ? 0 : -1;
    while (node >= 0) node = goesLeft(tree, node, x) ? tree.left[node]! : tree.right[node]!;
    sum += tree.leaf[~node]!;
  }
  return sum;
}

// The path from the root to the current node, one row per depth, allocated once because this runs for every slider move.
const ROW = 64;
const pathFeature = new Int32Array(ROW * ROW);
const pathZero = new Float64Array(ROW * ROW); // share of customers that go this way without knowing the feature
const pathOne = new Float64Array(ROW * ROW); // 1 if this customer goes this way
const pathWeight = new Float64Array(ROW * ROW);

/**
 * Path-dependent TreeSHAP (Lundberg et al., 2018, algorithm 2), the method LightGBM uses for pred_contrib.
 * Returns one value per feature, in log-odds. They add up to the score minus the model's average.
 */
export function shapValues(trees: Tree[], x: Float32Array): Float64Array {
  const shap = new Float64Array(x.length);
  for (const tree of trees) if (tree.feature.length) explain(tree, x, shap);
  return shap;
}

function explain(tree: Tree, x: Float32Array, shap: Float64Array): void {
  const count = (node: number) => (node < 0 ? tree.leafCount[~node]! : tree.nodeCount[node]!);

  const visit = (node: number, depth: number, parent: number, zero: number, one: number, feature: number): void => {
    if (depth >= ROW) throw new Error("The tree is too deep");
    const row = parent + ROW;
    pathFeature.copyWithin(row, parent, parent + depth);
    pathZero.copyWithin(row, parent, parent + depth);
    pathOne.copyWithin(row, parent, parent + depth);
    pathWeight.copyWithin(row, parent, parent + depth);
    pathFeature[row + depth] = feature;
    pathZero[row + depth] = zero;
    pathOne[row + depth] = one;
    pathWeight[row + depth] = depth === 0 ? 1 : 0;
    for (let i = depth - 1; i >= 0; i--) {
      const weight = pathWeight[row + i]!;
      pathWeight[row + i + 1]! += (one * weight * (i + 1)) / (depth + 1);
      pathWeight[row + i] = (zero * weight * (depth - i)) / (depth + 1);
    }

    if (node < 0) {
      for (let i = 1; i <= depth; i++) {
        const share = pathOne[row + i]! - pathZero[row + i]!;
        shap[pathFeature[row + i]!]! += unwoundSum(row, depth, i) * share * tree.leaf[~node]!;
      }
      return;
    }

    const split = tree.feature[node]!;
    const left = goesLeft(tree, node, x);
    const taken = left ? tree.left[node]! : tree.right[node]!;
    const other = left ? tree.right[node]! : tree.left[node]!;
    // A feature that was already used on this path is taken out first, so it only counts once.
    let [zeroBefore, oneBefore, length] = [1, 1, depth];
    let seen = 1;
    while (seen <= depth && pathFeature[row + seen] !== split) seen++;
    if (seen <= depth) {
      zeroBefore = pathZero[row + seen]!;
      oneBefore = pathOne[row + seen]!;
      unwind(row, depth, seen);
      length = depth - 1;
    }
    const total = count(node);
    visit(taken, length + 1, row, (zeroBefore * count(taken)) / total, oneBefore, split);
    visit(other, length + 1, row, (zeroBefore * count(other)) / total, 0, split);
  };
  // The first row is empty: the root has no path yet.
  visit(0, 0, 0, 1, 1, -1);
}

/** The total weight of the path if one of its features were removed. */
function unwoundSum(row: number, depth: number, removed: number): number {
  const zero = pathZero[row + removed]!;
  const one = pathOne[row + removed]!;
  let next = pathWeight[row + depth]!;
  let total = 0;
  for (let i = depth - 1; i >= 0; i--) {
    const weight = pathWeight[row + i]!;
    if (one !== 0) {
      const part = (next * (depth + 1)) / ((i + 1) * one);
      total += part;
      next = weight - (part * zero * (depth - i)) / (depth + 1);
    } else {
      total += (weight * (depth + 1)) / (zero * (depth - i));
    }
  }
  return total;
}

function unwind(row: number, depth: number, removed: number): void {
  const zero = pathZero[row + removed]!;
  const one = pathOne[row + removed]!;
  let next = pathWeight[row + depth]!;
  for (let i = depth - 1; i >= 0; i--) {
    const weight = pathWeight[row + i]!;
    if (one !== 0) {
      pathWeight[row + i] = (next * (depth + 1)) / ((i + 1) * one);
      next = weight - (pathWeight[row + i]! * zero * (depth - i)) / (depth + 1);
    } else {
      pathWeight[row + i] = (weight * (depth + 1)) / (zero * (depth - i));
    }
  }
  for (let i = removed; i < depth; i++) {
    pathFeature[row + i] = pathFeature[row + i + 1]!;
    pathZero[row + i] = pathZero[row + i + 1]!;
    pathOne[row + i] = pathOne[row + i + 1]!;
  }
}
