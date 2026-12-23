/** Runs after `vite build`: writes one HTML file per page and the link preview image, then checks what will be public. */
import { runnerImport } from "vite";

const load = async (file) => (await runnerImport(file, { configFile: false })).module;
await (await load("./build/previews.tsx")).writePages("dist");
const { PACKAGE_DIR } = await load("./scoring/location.ts");
(await load("./build/static-check.ts")).checkStatic("dist", PACKAGE_DIR);
