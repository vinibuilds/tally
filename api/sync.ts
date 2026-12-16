import { authConfigFromEnv } from "../src/server/auth";
import { nodeHandler } from "../src/server/node-adapter";
import { pgStore } from "../src/server/pg-store";

export default nodeHandler({
  store: pgStore(process.env.DATABASE_URL ?? ""),
  auth: authConfigFromEnv(process.env),
});
