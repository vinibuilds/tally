import type { IncomingMessage, ServerResponse } from "node:http";
import { authConfigFromEnv } from "../src/server/auth";
import { handleSyncRequest } from "../src/server/handler";
import { pgStore } from "../src/server/pg-store";

const store = pgStore(process.env.DATABASE_URL ?? "");
const auth = authConfigFromEnv(process.env);

/** Vercel hands a Node request; the handler speaks the web Request/Response so tests can call it directly. */
export default async function sync(req: IncomingMessage, res: ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const request = new Request(`https://${req.headers.host ?? "focus"}${req.url ?? "/"}`, {
    method: req.method,
    headers: req.headers as Record<string, string>,
    body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
  });
  const response = await handleSyncRequest(request, { store, auth });
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  res.end(Buffer.from(await response.arrayBuffer()));
}
