/**
 * Writes ../.vercel/output for Vercel: the static site, and one private function with the models next to it.
 * https://vercel.com/docs/build-output-api
 */
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import { WASM_FILE } from "../scoring/location";
import { hasPackage } from "../scoring/package";

/** What the function reads. The Python results for the parity test stay out. */
const PACKAGE_FILES = ["meta.json", "lgbm.txt", "gru0.onnx", "gru1.onnx", "statements.f32", "days.i32"];

const CONFIG = {
  version: 3,
  routes: [
    { src: "^/assets/(.*)$", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
    { src: "^/(.+)/$", status: 308, headers: { Location: "/$1" } },
    { src: "^/illustrative/ILL-\\d{4}$", dest: "/illustrative" },
    { handle: "filesystem" },
    { src: "^/.*$", status: 404, dest: "/404.html" },
  ],
};
const FUNCTION = {
  runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 15,
};

const json = (file: string, value: unknown) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

export async function writeDeployment(dist: string, scoringPackage: string, output: string): Promise<void> {
  if (!hasPackage(scoringPackage)) throw new Error(`There is no scoring package in ${scoringPackage}`);
  rmSync(output, { recursive: true, force: true });
  const statics = join(output, "static");
  cpSync(dist, statics, { recursive: true });
  const pages = readdirSync(dist, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && readdirSync(join(dist, entry.name)).includes("index.html"))
    .map((entry) => [`${entry.name}/index.html`, { path: entry.name, contentType: "text/html; charset=utf-8" }]);
  json(join(output, "config.json"), { ...CONFIG, overrides: Object.fromEntries(pages) });

  const folder = join(output, "functions", "api", "score.func");
  await build({
    configFile: false, logLevel: "warn", publicDir: false,
    ssr: { noExternal: true },
    build: { ssr: "scoring/function.ts", outDir: folder, emptyOutDir: true, target: "node22", rolldownOptions: { output: { entryFileNames: "index.mjs", codeSplitting: false } } },
  });
  json(join(folder, ".vc-config.json"), FUNCTION);
  mkdirSync(join(folder, "package"));
  for (const file of PACKAGE_FILES) cpSync(join(scoringPackage, file), join(folder, "package", file));
  cpSync(WASM_FILE, join(folder, "ort.wasm"));
  console.log(`Wrote the site and the scoring function to ${output}`);
}
