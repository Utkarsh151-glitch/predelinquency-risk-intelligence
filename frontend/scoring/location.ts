import { join } from "node:path";

/** The private scoring package, relative to frontend/. CI and Vercel download it; locally the Python export writes it. */
export const PACKAGE_DIR = process.env.SCORING_PACKAGE ?? join("..", "models", "serving");
export const WASM_FILE = join("node_modules", "onnxruntime-web", "dist", "ort-wasm-simd-threaded.wasm");
