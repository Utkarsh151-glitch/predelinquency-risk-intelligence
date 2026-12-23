/** Runs on Vercel after `npm run build`: gets the scoring package and writes the deployment. */
import { runnerImport } from "vite";
import { fetchPackage } from "./fetch-package.mjs";
import { smokeTest } from "./smoke.mjs";

const load = async (file) => (await runnerImport(file, { configFile: false })).module;
const { PACKAGE_DIR } = await load("./scoring/location.ts");
await fetchPackage(PACKAGE_DIR);
(await load("./build/static-check.ts")).checkStatic("dist", PACKAGE_DIR);
await (await load("./build/deploy.ts")).writeDeployment("dist", PACKAGE_DIR, "../.vercel/output");
await smokeTest("../.vercel/output");
