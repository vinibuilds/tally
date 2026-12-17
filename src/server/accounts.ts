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

/** Removes every picture in the person's folder of the private bucket. Throws if Storage refuses. */
export async function removePictures(api: AdminApi, userId: string): Promise<number> {
  const doFetch = api.fetch ?? fetch;
  const base = `${api.supabaseUrl.replace(/\/$/, "")}/storage/v1/object`;
  let removed = 0;
  for (;;) {
    const list = await doFetch(`${base}/list/pictures`, {
      method: "POST",
      headers: headers(api),
      body: JSON.stringify({ prefix: `${userId}/`, limit: 100, offset: 0 }),
    });
    if (!list.ok) throw new Error(`listing pictures: ${list.status}`);
    const items = (await list.json()) as { name: string }[];
    if (items.length === 0) return removed;
    const del = await doFetch(`${base}/pictures`, {
      method: "DELETE",
      headers: headers(api),
      body: JSON.stringify({ prefixes: items.map((i) => `${userId}/${i.name}`) }),
    });
    if (!del.ok) throw new Error(`removing pictures: ${del.status}`);
    removed += items.length;
  }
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
