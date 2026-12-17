import { deleteAccountsHandler } from "../src/server/accounts";
import { webToNode } from "../src/server/node-adapter";
import { pgStore } from "../src/server/pg-store";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET, DATABASE_URL } = process.env;

export default webToNode(
  deleteAccountsHandler({
    store: pgStore(DATABASE_URL ?? ""),
    admin:
      SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
        ? { supabaseUrl: SUPABASE_URL, serviceKey: SUPABASE_SERVICE_ROLE_KEY }
        : null,
    secret: CRON_SECRET,
  }),
);
