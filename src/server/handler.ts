import type { JWTPayload } from "jose";
import {
  type Change,
  MAX_CHANGES,
  mergeChange,
  type SyncedRecord,
  type SyncRequest,
  type SyncResponse,
} from "../lib/sync-core";
import { type AuthConfig, AuthError, verifyBearer } from "./auth";

export interface Sql {
  query(text: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}

/** Runs `fn` in one database transaction. Adapters exist for node-postgres (production) and PGlite (tests). */
export interface Store {
  transaction<T>(fn: (sql: Sql) => Promise<T>): Promise<T>;
}

export const PAGE = 500;
const MAX_BODY = 2_000_000;
const KINDS = new Set(["task", "completion", "settings"]);

/**
 * Every statement after this runs as the signed-in user, so the row-level-security policy,
 * not only the filters in this file, decides which rows are visible.
 */
async function actAs(sql: Sql, claims: JWTPayload) {
  await sql.query("set local role authenticated");
  await sql.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
  // One writer per user at a time keeps `seq` in commit order, so a pull never skips a row.
  await sql.query("select pg_advisory_xact_lock(hashtext($1))", [String(claims.sub)]);
}

function parse(body: unknown): SyncRequest {
  const b = body as Partial<SyncRequest> | null;
  if (!b || typeof b !== "object" || !Array.isArray(b.changes) || !Number.isFinite(b.since))
    throw new Error("bad request");
  if (b.changes.length > MAX_CHANGES) throw new Error("too many changes");
  for (const c of b.changes as Change[]) {
    if (
      !KINDS.has(c?.kind) ||
      typeof c.id !== "string" ||
      !c.id ||
      c.id.length > 100 ||
      !Number.isFinite(c.t) ||
      !c.fields ||
      typeof c.fields !== "object" ||
      Array.isArray(c.fields)
    )
      throw new Error("bad change");
  }
  return { since: Number(b.since), changes: b.changes as Change[] };
}

export async function applySync(
  store: Store,
  claims: JWTPayload,
  request: SyncRequest,
): Promise<SyncResponse> {
  return store.transaction(async (sql) => {
    await actAs(sql, claims);
    for (const change of request.changes) {
      const { rows } = await sql.query(
        "select data, clock from focus_records where kind = $1 and id = $2 for update",
        [change.kind, change.id],
      );
      const row = rows[0];
      const current: SyncedRecord | undefined = row
        ? { kind: change.kind, id: change.id, data: row.data as never, clock: row.clock as never }
        : undefined;
      const merged = mergeChange(current, change);
      // An unchanged record keeps its seq, otherwise two devices would echo each other forever.
      if (current && JSON.stringify(merged.clock) === JSON.stringify(current.clock)) continue;
      await sql.query(
        `insert into focus_records (kind, id, data, clock) values ($1, $2, $3, $4)
         on conflict (user_id, kind, id)
         do update set data = excluded.data, clock = excluded.clock, seq = nextval('focus_seq')`,
        [change.kind, change.id, JSON.stringify(merged.data), JSON.stringify(merged.clock)],
      );
    }
    const { rows } = await sql.query(
      "select kind, id, data, clock, seq from focus_records where seq > $1 order by seq limit $2",
      [request.since, PAGE + 1],
    );
    const page = rows.slice(0, PAGE).map((r) => ({
      kind: r.kind as SyncedRecord["kind"],
      id: r.id as string,
      data: r.data as SyncedRecord["data"],
      clock: r.clock as SyncedRecord["clock"],
      seq: Number(r.seq),
    }));
    return {
      records: page,
      cursor: page.at(-1)?.seq ?? request.since,
      more: rows.length > PAGE,
    };
  });
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export async function handleSyncRequest(
  request: Request,
  deps: { store: Store; auth: AuthConfig },
): Promise<Response> {
  if (request.method !== "POST") return json(405, { error: "use POST" });
  let claims: JWTPayload;
  try {
    claims = await verifyBearer(request.headers.get("authorization"), deps.auth);
  } catch (e) {
    if (e instanceof AuthError) return json(e.status, { error: e.message });
    throw e;
  }
  const text = await request.text();
  if (text.length > MAX_BODY) return json(413, { error: "request too large" });
  let parsed: SyncRequest;
  try {
    parsed = parse(JSON.parse(text));
  } catch (e) {
    return json(400, { error: (e as Error).message });
  }
  try {
    return json(200, await applySync(deps.store, claims, parsed));
  } catch {
    return json(500, { error: "sync failed" });
  }
}
