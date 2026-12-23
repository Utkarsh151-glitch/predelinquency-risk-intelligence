/** The HTTP side of the scoring function: POST /api/score. */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { RateLimit } from "./limit";
import type { Package } from "./package";
import { applyChange, readRequest } from "./request";

const MAX_BODY = 2_000; // bytes; a full request is about 200

class Refused extends Error {
  constructor(readonly status: number, message: string, readonly headers: Record<string, string> = {}) {
    super(message);
  }
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Refused(413, "The request is too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Refused(400, "The request isn't valid JSON");
  }
}

/** Vercel sets this header itself, so a visitor can't choose it. */
const visitorOf = (request: IncomingMessage) => {
  const address = request.headers["x-real-ip"];
  return (Array.isArray(address) ? address[0] : address) ?? request.socket.remoteAddress ?? "unknown";
};

export function createHandler(load: () => Promise<Package>, limit: RateLimit) {
  let loading: Promise<Package> | undefined;
  const ready = () => {
    loading ??= load().catch((error: unknown) => {
      loading = undefined; // try again on the next request
      throw error;
    });
    return loading;
  };

  async function answer(request: IncomingMessage): Promise<unknown> {
    if (request.method !== "POST") throw new Refused(405, "Use POST", { allow: "POST" });
    // Browsers ask for permission before sending JSON to another site, and this function never gives it.
    if (!request.headers["content-type"]?.startsWith("application/json")) throw new Refused(415, "Send JSON");
    const wait = limit.check(visitorOf(request), Date.now());
    if (wait > 0) throw new Refused(429, "Too many requests. Wait a moment and try again.", { "retry-after": String(wait) });

    const body = await readBody(request);
    const { scorer, customer } = await ready();
    const change = readRequest(body, scorer.meta);
    if (typeof change === "string") throw new Refused(400, change);
    const history = customer(change.id);
    if (!history) throw new Refused(404, "There is no illustrative customer with this ID");
    const result = await scorer.score(applyChange(history, change, scorer.meta));
    return { id: change.id, ...result };
  }

  return async function handler(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
      response.end(JSON.stringify(body));
    };
    try {
      send(200, await answer(request));
    } catch (error) {
      if (error instanceof Refused) return send(error.status, { error: error.message }, error.headers);
      console.error(error); // the details stay in the log
      send(500, { error: "Scoring failed" });
    }
  };
}
