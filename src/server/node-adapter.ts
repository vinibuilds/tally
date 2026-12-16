import type { IncomingMessage, ServerResponse } from "node:http";
import type { AuthConfig } from "./auth";
import { handleSyncRequest, type Store } from "./handler";

/** Vercel and the e2e server hand over a Node request; the handlers speak the web Request/Response. */
export function webToNode(handle: (request: Request) => Response | Promise<Response>) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const hasBody = req.method !== "GET" && req.method !== "HEAD";
    const proto = req.headers["x-forwarded-proto"] ?? "http";
    const request = new Request(`${proto}://${req.headers.host ?? "focus"}${req.url ?? "/"}`, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: hasBody ? Buffer.concat(chunks) : undefined,
    });
    const response = await handle(request);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    res.end(Buffer.from(await response.arrayBuffer()));
  };
}

export function nodeHandler(deps: { store: Store; auth: AuthConfig }) {
  return webToNode((request) => handleSyncRequest(request, deps));
}
