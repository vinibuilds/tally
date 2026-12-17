import type { Store } from "./handler";

/** An account asked to be deleted goes this many days later, so Undo has time. */
export const GRACE_DAYS = 7;
const GRACE_MS = GRACE_DAYS * 86_400_000;

export interface AdminApi {
  supabaseUrl: string;
  /** The service-role key: bypasses every policy, so it lives only in this server's environment. */
  serviceKey: string;
  fetch?: typeof fetch;
}

/**
 * People whose deletion was requested at least GRACE_DAYS ago and not undone. The request is the
 * `deletionRequestedAt` field of their synced settings; Undo sets it back to null. Runs as the
 * database owner, so it sees every person's row: only the cron handler calls it.
 */
export async function dueAccounts(store: Store, now: number): Promise<string[]> {
  return store.transaction(async (sql) => {
    const { rows } = await sql.query(
      `select user_id from focus.records
        where kind = 'settings' and id = 'main'
          and data ->> 'deletionRequestedAt' ~ '^[0-9]{1,15}$'
          and (data ->> 'deletionRequestedAt')::bigint <= $1`,
      [now - GRACE_MS],
    );
    return rows.map((r) => String(r.user_id));
  });
}

const headers = (api: AdminApi) => ({
  authorization: `Bearer ${api.serviceKey}`,
  apikey: api.serviceKey,
  "content-type": "application/json",
});

/** Deepest folder removed. The insert policy checks only the first folder, so a person can nest objects in their own. */
const MAX_DEPTH = 8;

/**
 * Removes every object under the person's folder of the private bucket, nested ones included.
 * Throws if Storage refuses, or if a round leaves entries it cannot remove (so the account is kept
 * and tried again, instead of the job looping on it).
 */
export async function removePictures(api: AdminApi, userId: string): Promise<number> {
  const doFetch = api.fetch ?? fetch;
  const base = `${api.supabaseUrl.replace(/\/$/, "")}/storage/v1/object`;
  const clear = async (prefix: string, depth: number): Promise<number> => {
    if (depth > MAX_DEPTH) throw new Error("pictures nested too deep");
    let removed = 0;
    for (;;) {
      const list = await doFetch(`${base}/list/pictures`, {
        method: "POST",
        headers: headers(api),
        body: JSON.stringify({ prefix, limit: 100, offset: 0 }),
      });
      if (!list.ok) throw new Error(`listing pictures: ${list.status}`);
      // Storage lists a folder as an entry with a null id; only files can be deleted.
      const items = (await list.json()) as { name: string; id: string | null }[];
      if (items.length === 0) return removed;
      const files = items.filter((i) => i.id !== null);
      let round = 0;
      for (const folder of items.filter((i) => i.id === null))
        round += await clear(`${prefix}${folder.name}/`, depth + 1);
      if (files.length) {
        const del = await doFetch(`${base}/pictures`, {
          method: "DELETE",
          headers: headers(api),
          body: JSON.stringify({ prefixes: files.map((i) => `${prefix}${i.name}`) }),
        });
        if (!del.ok) throw new Error(`removing pictures: ${del.status}`);
        round += files.length;
      }
      if (round === 0) throw new Error("pictures left that could not be removed");
      removed += round;
    }
  };
  return clear(`${userId}/`, 0);
}

/**
 * Pictures first, then the account: deleting the auth user cascades to their rows, and a person
 * whose pictures could not be removed stays and is tried again tomorrow rather than leaving files behind.
 */
export async function deleteAccount(api: AdminApi, userId: string): Promise<void> {
  const doFetch = api.fetch ?? fetch;
  await removePictures(api, userId);
  const res = await doFetch(`${api.supabaseUrl.replace(/\/$/, "")}/auth/v1/admin/users/${userId}`, {
    method: "DELETE",
    headers: headers(api),
  });
  // Already gone (an earlier run got this far) counts as done.
  if (!res.ok && res.status !== 404) throw new Error(`deleting the account: ${res.status}`);
}

export interface CronDeps {
  store: Store;
  admin: AdminApi | null;
  /** Vercel sends this as a bearer token on every cron call. */
  secret: string | undefined;
  now?: () => number;
}

export function deleteAccountsHandler(deps: CronDeps) {
  return async (request: Request): Promise<Response> => {
    const reply = (status: number, body: unknown) => Response.json(body, { status });
    if (!deps.secret || request.headers.get("authorization") !== `Bearer ${deps.secret}`)
      return reply(401, { error: "not allowed" });
    if (!deps.admin) return reply(500, { error: "no service key" });
    const due = await dueAccounts(deps.store, (deps.now ?? Date.now)());
    let deleted = 0;
    let failed = 0;
    for (const id of due) {
      try {
        await deleteAccount(deps.admin, id);
        deleted++;
      } catch (e) {
        failed++;
        console.error("account deletion failed:", e instanceof Error ? e.message : e);
      }
    }
    return reply(200, { due: due.length, deleted, failed });
  };
}
