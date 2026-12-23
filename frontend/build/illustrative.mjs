/** Writes public/data/illustrative/ from the private scoring package. */
import { runnerImport } from "vite";

const { module } = await runnerImport("./scoring/publish.ts", { configFile: false });
await module.publish("public/data/illustrative");
