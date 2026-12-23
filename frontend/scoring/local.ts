/** The scoring function for `npm run dev`, on the scoring package that the Python export wrote on this computer. */
import { createHandler } from "./handler";
import { RateLimit } from "./limit";
import { PACKAGE_DIR, WASM_FILE } from "./location";
import { loadPackage } from "./package";

export default createHandler(() => loadPackage(PACKAGE_DIR, WASM_FILE), new RateLimit(60, 60_000));
