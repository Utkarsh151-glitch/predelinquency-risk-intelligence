import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

/** Runs the scoring function inside the development server, because Vercel does it only once deployed. */
const localScoring: Plugin = {
  name: "local-scoring",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/api/score", async (request, response, next) => {
      try {
        const { default: handler } = await server.ssrLoadModule("/scoring/local.ts");
        await handler(request, response);
      } catch (error) {
        next(error);
      }
    });
  },
};

export default defineConfig({
  plugins: [react(), localScoring],
  // The local pages reach the Python API through this server, so the browser stays on one address.
  server: { proxy: { "/local-api": { target: "http://127.0.0.1:8000", rewrite: (path) => path.replace(/^\/local-api/, "") } } },
  test: { environment: "jsdom", testTimeout: 20_000, setupFiles: "./src/test-setup.ts" },
});
