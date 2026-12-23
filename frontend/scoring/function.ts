/** The entry point on Vercel. The build puts the scoring package and the WebAssembly file next to it. */
import { join } from "node:path";
import { createHandler } from "./handler";
import { RateLimit } from "./limit";
import { loadPackage } from "./package";

const here = import.meta.dirname;
const scoring = loadPackage(join(here, "package"), join(here, "ort.wasm")); // starts loading before the first request
scoring.catch(() => {}); // the handler reports it
let first = true;

export default createHandler(
  () => {
    if (first) {
      first = false;
      return scoring;
    }
    return loadPackage(join(here, "package"), join(here, "ort.wasm"));
  },
  new RateLimit(60, 60_000),
);
