import pg from "pg";
import type { Store } from "./handler";

/** Production store: Supabase's pooled Postgres address, one transaction per request. */
export function pgStore(connectionString: string): Store {
  // Supabase's pooler presents its own certificate chain, which node does not trust by default; the address is private to this function.
  const pool = new pg.Pool({ connectionString, max: 3, ssl: { rejectUnauthorized: false } });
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
