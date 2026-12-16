import { createServer } from "node:http";
import { handleSyncRequest } from "../../src/server/handler";
import { createStandIn } from "../../tests/support/standin";

export const API_PORT = 4181;

/** The sync API on a Postgres stand-in (PGlite), reachable from the preview server at /api/sync. */
export default async function globalSetup() {
  const standIn = await createStandIn();
  const owner = await standIn.signUp("owner@example.com");
  process.env.E2E_USER_ID = owner.id;
  process.env.E2E_TOKEN = owner.token;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const response = await handleSyncRequest(
      new Request(`http://localhost${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
      }),
      { store: standIn.store, auth: standIn.auth },
    );
    res.statusCode = response.status;
    res.setHeader("content-type", "application/json");
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((ok) => server.listen(API_PORT, ok));
  return async () => {
    server.close();
    await standIn.pg.close();
  };
}
