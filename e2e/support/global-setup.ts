import { createServer } from "node:http";
import { nodeHandler } from "../../src/server/node-adapter";
import { createStandIn } from "../../tests/support/standin";

export const API_PORT = Number(process.env.E2E_API_PORT ?? 4181);

/** The sync API on a Postgres stand-in (PGlite), reachable from the preview server at /api/sync. */
export default async function globalSetup() {
  const standIn = await createStandIn();
  // One account per repeat of the journey, so a repeat never starts from the previous run's data.
  const owners = [];
  for (let i = 0; i < 30; i++) owners.push(await standIn.signUp(`owner${i}@example.com`));
  process.env.E2E_USERS = JSON.stringify(owners);
  const server = createServer(nodeHandler({ store: standIn.store, auth: standIn.auth }));
  await new Promise<void>((ok) => server.listen(API_PORT, ok));
  return async () => {
    server.close();
    await standIn.pg.close();
  };
}
