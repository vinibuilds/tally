import { authConfigFromEnv } from "../src/server/auth";
import { mcpHandler, storageReader } from "../src/server/mcp";
import { webToNode } from "../src/server/node-adapter";
import { pgStore } from "../src/server/pg-store";

export default webToNode(
  mcpHandler({
    store: pgStore(process.env.DATABASE_URL ?? ""),
    auth: authConfigFromEnv(process.env),
    siteUrl: process.env.FOCUS_SITE_URL,
    readPicture: storageReader(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY),
  }),
);
