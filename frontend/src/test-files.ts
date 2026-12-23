/** Answers requests in tests with the published files, by address, like the real site. */
import { existsSync, readFileSync } from "node:fs";

export async function publicFiles(url: string | URL | Request): Promise<Response> {
  const file = `public${String(url)}`;
  return existsSync(file) ? new Response(readFileSync(file, "utf8")) : new Response("", { status: 404 });
}
