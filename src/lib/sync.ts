import type { FocusDb, OutboxRow } from "./db";
import {
  beats,
  type Change,
  flatten,
  type Kind,
  MAX_CHANGES,
  type SyncRequest,
  type SyncResponse,
  unflatten,
} from "./sync-core";
import type { Completion, Settings, Task } from "./types";

export type SyncTransport = (request: SyncRequest) => Promise<SyncResponse>;

const cursorKey = (userId: string) => `syncCursor:${userId}`;

/** The moment a local record was last written, used to stamp its fields on the first upload. */
function stamp(kind: Kind, record: Task | Completion | Settings): number {
  if (kind === "completion") {
    const c = record as Completion;
    return Math.max(c.doneAt, c.undoneAt ?? 0);
  }
  return (record as Task | Settings).updatedAt ?? 0;
}

/**
 * First sign-in on this device (or a different account): queue everything stored here once.
 * Ids are stable and the server merges by id, so an interrupted or repeated upload adds nothing twice.
 */
export async function queueFirstUpload(db: FocusDb, userId: string): Promise<boolean> {
  return db.transaction(
    "rw",
    db.tasks,
    db.completions,
    db.settings,
    db.meta,
    db.outbox,
    async () => {
      if ((await db.meta.get("syncUser"))?.value === userId) return false;
      const rows: OutboxRow[] = [];
      for (const r of await db.tasks.toArray())
        rows.push({ kind: "task", id: r.id, fields: flatten(r), t: stamp("task", r) });
      for (const r of await db.completions.toArray())
        rows.push({ kind: "completion", id: r.id, fields: flatten(r), t: stamp("completion", r) });
      for (const r of await db.settings.toArray())
        rows.push({ kind: "settings", id: r.id, fields: flatten(r), t: stamp("settings", r) });
      await db.outbox.bulkAdd(rows);
      await db.meta.put({ key: "syncUser", value: userId });
      await db.meta.delete(cursorKey(userId));
      return true;
    },
  );
}

/** Does a write still waiting in the outbox beat this server value? Then the server value must not overwrite it. */
function pendingBeats(
  pending: OutboxRow[],
  kind: Kind,
  id: string,
  field: string,
  t: number,
  value: unknown,
) {
  return pending.some(
    (p) =>
      p.kind === kind && p.id === id && field in p.fields && beats(p.t, p.fields[field], t, value),
  );
}

async function apply(db: FocusDb, response: SyncResponse, pending: OutboxRow[]) {
  const tables = { task: db.tasks, completion: db.completions, settings: db.settings } as const;
  for (const rec of response.records) {
    const table = tables[rec.kind] as FocusDb["tasks"];
    const local = await table.get(rec.id);
    const fields = local ? flatten(local) : {};
    for (const [field, value] of Object.entries(rec.data)) {
      const t = rec.clock[field] ?? 0;
      if (!pendingBeats(pending, rec.kind, rec.id, field, t, value)) fields[field] = value;
    }
    await table.put(unflatten(rec.kind, fields, rec.id) as Task);
  }
}

export interface SyncResult {
  sent: number;
  received: number;
}

/** One push-and-pull round, repeated while the server has more to give. */
export async function syncOnce(
  db: FocusDb,
  userId: string,
  transport: SyncTransport,
): Promise<SyncResult> {
  await queueFirstUpload(db, userId);
  const result = { sent: 0, received: 0 };
  for (;;) {
    const queued = await db.outbox.orderBy("seq").toArray();
    const outbox = queued.slice(0, MAX_CHANGES);
    const lastSeq = outbox.at(-1)?.seq ?? 0;
    const since = Number((await db.meta.get(cursorKey(userId)))?.value ?? 0);
    const changes: Change[] = outbox.map(({ kind, id, fields, t }) => ({ kind, id, fields, t }));
    const response = await transport({ since, changes });
    await db.transaction(
      "rw",
      db.tasks,
      db.completions,
      db.settings,
      db.meta,
      db.outbox,
      async () => {
        await db.outbox.where("seq").belowOrEqual(lastSeq).delete();
        // Writes made while the request was in flight stay queued and are protected here.
        await apply(db, response, await db.outbox.toArray());
        await db.meta.put({ key: cursorKey(userId), value: String(response.cursor) });
      },
    );
    result.sent += changes.length;
    result.received += response.records.length;
    if (!response.more && queued.length <= MAX_CHANGES) return result;
  }
}

/** What the status line needs: is anything still waiting to leave this device? */
export async function pendingCount(db: FocusDb): Promise<number> {
  return db.outbox.count();
}

export function httpTransport(getToken: () => Promise<string | null>): SyncTransport {
  return async (request) => {
    const token = await getToken();
    if (!token) throw new Error("not signed in");
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify(request),
    });
    if (!res.ok) throw new Error(`sync failed: ${res.status}`);
    return (await res.json()) as SyncResponse;
  };
}

export interface Export {
  app: "focus";
  version: 1;
  exportedAt: string;
  tasks: Task[];
  completions: Completion[];
  settings: Settings[];
}

/** Everything on this device, tombstoned tasks and unticked completions included, so nothing is hidden from the owner. */
export async function exportData(db: FocusDb, now = new Date()): Promise<Export> {
  return {
    app: "focus",
    version: 1,
    exportedAt: now.toISOString(),
    tasks: await db.tasks.toArray(),
    completions: await db.completions.toArray(),
    settings: await db.settings.toArray(),
  };
}
