import { createServer } from "node:http";
import { mcpHandler } from "../../src/server/mcp";
import { nodeHandler, webToNode } from "../../src/server/node-adapter";
import { createStandIn } from "../../tests/support/standin";

export const API_PORT = Number(process.env.E2E_API_PORT ?? 4181);

/** The sync API and the MCP endpoint on a Postgres stand-in (PGlite), reachable on the API port; the preview server proxies /api/sync to it, and tests call /api/mcp there directly. */
export default async function globalSetup() {
  const standIn = await createStandIn();
  // One account per repeat of the journey, so a repeat never starts from the previous run's data.
  const owners = [];
  for (let i = 0; i < 30; i++) owners.push(await standIn.signUp(`owner${i}@example.com`));
  process.env.E2E_USERS = JSON.stringify(owners);
  const sync = nodeHandler({ store: standIn.store, auth: standIn.auth });
  const mcp = webToNode(mcpHandler({ store: standIn.store, auth: standIn.auth }));
  const server = createServer((req, res) =>
    (req.url?.startsWith("/api/mcp") ? mcp : sync)(req, res),
  );
  await new Promise<void>((ok) => server.listen(API_PORT, ok));
  return async () => {
    server.close();
    await standIn.pg.close();
  };
}
