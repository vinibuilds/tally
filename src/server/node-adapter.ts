import type { IncomingMessage, ServerResponse } from "node:http";
import type { AuthConfig } from "./auth";
import { handleSyncRequest, type Store } from "./handler";

/** Vercel and the e2e server hand over a Node request; the handler speaks the web Request/Response. */
export function nodeHandler(deps: { store: Store; auth: AuthConfig }) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const request = new Request(`https://${req.headers.host ?? "focus"}${req.url ?? "/"}`, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
    });
    const response = await handleSyncRequest(request, deps);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });
    res.end(Buffer.from(await response.arrayBuffer()));
  };
}
