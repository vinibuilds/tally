import { createServer } from "node:http";
import { nodeHandler } from "../../src/server/node-adapter";
import { createStandIn } from "../../tests/support/standin";

export const API_PORT = 4181;

/** The sync API on a Postgres stand-in (PGlite), reachable from the preview server at /api/sync. */
export default async function globalSetup() {
  const standIn = await createStandIn();
  const owner = await standIn.signUp("owner@example.com");
  process.env.E2E_USER_ID = owner.id;
  process.env.E2E_TOKEN = owner.token;
  const server = createServer(nodeHandler({ store: standIn.store, auth: standIn.auth }));
  await new Promise<void>((ok) => server.listen(API_PORT, ok));
  return async () => {
    server.close();
    await standIn.pg.close();
  };
}
