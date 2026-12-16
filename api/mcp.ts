import { authConfigFromEnv } from "../src/server/auth";
import { mcpHandler, storageReader } from "../src/server/mcp";
import { webToNode } from "../src/server/node-adapter";
import { pgStore } from "../src/server/pg-store";

// The server's own clock decides "today" (the day starts at 4:00), so it needs the owner's time zone.
process.env.TZ = process.env.FOCUS_TIMEZONE || "UTC";

export default webToNode(
  mcpHandler({
    store: pgStore(process.env.DATABASE_URL ?? ""),
    auth: authConfigFromEnv(process.env),
    siteUrl: process.env.FOCUS_SITE_URL,
    readPicture: storageReader(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY),
  }),
);
