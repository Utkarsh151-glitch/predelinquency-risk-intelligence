/** Runs after `vite build`: writes one HTML file per page and the link preview image into dist/. */
import { runnerImport } from "vite";

const { module } = await runnerImport("./build/previews.tsx", { configFile: false });
await module.writePages("dist");
