/** Starts the bundled scoring function the way Vercel does, from a folder without node_modules, and asks it for a score. */
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export async function smokeTest(output) {
  const folder = mkdtempSync(join(tmpdir(), "score-function-"));
  let server;
  try {
    cpSync(join(output, "functions", "api", "score.func"), folder, { recursive: true });
    const started = performance.now();
    const { default: handler } = await import(pathToFileURL(join(folder, "index.mjs")).href);
    server = createServer(handler);
    await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
    const ask = async (body) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    const good = await ask({ id: "ILL-0001", scope: "latest", values: { P_2: 0.5 } });
    const first = Math.round(performance.now() - started);
    const probabilities = Object.values(good.body.scores ?? {}).map((score) => score.probability);
    if (good.status !== 200 || probabilities.length !== 3 || !probabilities.every((p) => p >= 0 && p <= 1))
      throw new Error(`The bundled function answered ${good.status}: ${JSON.stringify(good.body)}`);
    const bad = await ask({ id: "ILL-0001", scope: "latest", values: { P_2: 99 } });
    if (bad.status !== 400) throw new Error(`The bundled function accepted a value outside the limits (${bad.status})`);
    console.log(`The bundled function works: first answer after ${first} ms`);
  } finally {
    server?.close();
    rmSync(folder, { recursive: true, force: true });
  }
}
