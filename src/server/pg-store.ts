import pg from "pg";
import type { Store } from "./handler";
import { SUPABASE_CA } from "./supabase-ca";

/** Production store: Supabase's pooled Postgres address, one transaction per request. */
export function pgStore(connectionString: string): Store {
  const pool = new pg.Pool({
    connectionString,
    max: 3,
    ssl: { ca: SUPABASE_CA, rejectUnauthorized: true },
  });
  return {
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const result = await fn(client);
        await client.query("commit");
        return result;
      } catch (e) {
        await client.query("rollback").catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
  };
}
