import type { FocusDb, OutboxRow } from "./db";
import { SEED_TASKS } from "./seed";
import {
  type AnyRecord,
  beats,
  type Change,
  type Fields,
  flatten,
  type Kind,
  MAX_CHANGES,
  MAX_REQUEST_BYTES,
  type SyncRequest,
  type SyncResponse,
  unflatten,
} from "./sync-core";
import {
  type ClaudeLog,
  type Completion,
  type DayNote,
  DEFAULT_SETTINGS,
  type Picture,
  type Settings,
  type Task,
} from "./types";

export type SyncTransport = (request: SyncRequest) => Promise<SyncResponse>;

const cursorKey = (userId: string) => `syncCursor:${userId}`;

/**
 * The changes that upload a local record for the first time, one per distinct timestamp. A field still
 * holding its starting value (the seed task's, or the default setting) is stamped with the starting
 * time, so another device's real edit to it always wins; fields changed here get this device's edit time.
 */
function firstUpload(kind: Kind, record: AnyRecord): Change[] {
  const fields = flatten(record);
  if (kind === "settings") {
    // A deletion request belongs to the account it was made on: another account must never inherit it.
    // The zone read from this device is a starting value (time 0), so a hand-set zone on the account wins; two automatic fills settle by value.
    const { timeZone, deletionRequestedAt: _asked, ...rest } = fields;
    const changes = firstUploadOf(kind, record, rest);
    return timeZone === undefined
      ? changes
      : [{ kind, id: record.id, fields: { timeZone }, t: 0 }, ...changes];
  }
  return firstUploadOf(kind, record, fields);
}

function firstUploadOf(kind: Kind, record: AnyRecord, fields: Fields): Change[] {
  if (kind === "note" || kind === "claude") {
    // Written once with a single moment; the server merges by id.
    const r = record as DayNote | ClaudeLog;
    const t = "updatedAt" in r ? r.updatedAt : Math.max(r.at, r.undoneAt ?? 0);
    return [{ kind, id: r.id, fields, t }];
  }
  if (kind === "completion") {
    const c = record as Completion;
    return [{ kind, id: c.id, fields, t: Math.max(c.doneAt, c.undoneAt ?? 0) }];
  }
  if (kind === "picture") {
    const p = record as Picture;
    return [{ kind, id: p.id, fields, t: Math.max(p.createdAt, p.removedAt ?? 0) }];
  }
  const start = kind === "task" ? SEED_TASKS.find((t) => t.id === record.id) : DEFAULT_SETTINGS;
  const baseline = start ? flatten(start) : {};
  const startT = kind === "task" ? (start?.updatedAt ?? 0) : 0;
  const editT = (record as Task | Settings).updatedAt ?? 1;
  const byTime = new Map<number, Fields>();
  for (const [field, value] of Object.entries(fields)) {
    const untouched = start && JSON.stringify(value) === JSON.stringify(baseline[field]);
    const t = untouched ? startT : editT;
    byTime.set(t, { ...byTime.get(t), [field]: value });
  }
  return [...byTime].map(([t, f]) => ({ kind, id: record.id, fields: f, t }));
}

/**
 * First sign-in on this device (or a different account): queue everything stored here once.
 * Ids are stable and the server merges by id, so an interrupted or repeated upload adds nothing twice.
 */
export async function queueFirstUpload(db: FocusDb, userId: string): Promise<boolean> {
  return db.transaction(
    "rw",
    [
      db.tasks,
      db.completions,
      db.settings,
      db.pictures,
      db.notes,
      db.claudeLog,
      db.meta,
      db.outbox,
    ],
    async () => {
      if ((await db.meta.get("syncUser"))?.value === userId) return false;
      const rows: OutboxRow[] = [
        ...(await db.tasks.toArray()).flatMap((r) => firstUpload("task", r)),
        ...(await db.completions.toArray()).flatMap((r) => firstUpload("completion", r)),
        ...(await db.settings.toArray()).flatMap((r) => firstUpload("settings", r)),
        ...(await db.pictures.toArray()).flatMap((r) => firstUpload("picture", r)),
        ...(await db.notes.toArray()).flatMap((r) => firstUpload("note", r)),
        ...(await db.claudeLog.toArray()).flatMap((r) => firstUpload("claude", r)),
      ];
      await db.outbox.bulkAdd(rows);
      // Not queued: the request was made on the previous account, so this device forgets it.
      const asked = (await db.settings.get("main"))?.deletionRequestedAt;
      if (asked != null) await db.settings.update("main", { deletionRequestedAt: null });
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
  const tables = {
    task: db.tasks,
    completion: db.completions,
    settings: db.settings,
    picture: db.pictures,
    note: db.notes,
    claude: db.claudeLog,
  } as const;
  for (const rec of response.records) {
    const table = tables[rec.kind] as FocusDb["tasks"];
    const local = await table.get(rec.id);
    const fields = local ? flatten(local) : {};
    for (const [field, value] of Object.entries(rec.data)) {
      const t = rec.clock[field] ?? 0;
      if (!pendingBeats(pending, rec.kind, rec.id, field, t, value)) fields[field] = value;
    }
    const merged = unflatten(rec.kind, fields, rec.id) as Task;
    // A picture arriving from another device has no copy here yet; one already here keeps its blob.
    await table.put(
      rec.kind === "picture"
        ? ({ blob: null, uploaded: false, purged: false, ...local, ...merged } as unknown as Task)
        : merged,
    );
  }
}

export interface SyncResult {
  sent: number;
  received: number;
}

/** As many queued changes as fit one request: at most MAX_CHANGES, and a body under the server's byte limit. Always at least one. */
function batchWithin(queued: OutboxRow[]): OutboxRow[] {
  const batch: OutboxRow[] = [];
  // The envelope ({"since":…,"changes":[…]}) and commas are covered by the headroom.
  let bytes = 1_000;
  for (const row of queued) {
    const size = new TextEncoder().encode(
      JSON.stringify({ kind: row.kind, id: row.id, fields: row.fields, t: row.t }),
    ).length;
    if (batch.length > 0 && (batch.length >= MAX_CHANGES || bytes + size + 1 > MAX_REQUEST_BYTES))
      break;
    batch.push(row);
    bytes += size + 1;
  }
  return batch;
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
    const outbox = batchWithin(queued);
    const lastSeq = outbox.at(-1)?.seq ?? 0;
    const since = Number((await db.meta.get(cursorKey(userId)))?.value ?? 0);
    const changes: Change[] = outbox.map(({ kind, id, fields, t }) => ({ kind, id, fields, t }));
    const response = await transport({ since, changes });
    await db.transaction(
      "rw",
      [
        db.tasks,
        db.completions,
        db.settings,
        db.pictures,
        db.notes,
        db.claudeLog,
        db.meta,
        db.outbox,
      ],
      async () => {
        await db.outbox.where("seq").belowOrEqual(lastSeq).delete();
        // Writes made while the request was in flight stay queued and are protected here.
        await apply(db, response, await db.outbox.toArray());
        await db.meta.put({ key: cursorKey(userId), value: String(response.cursor) });
      },
    );
    result.sent += changes.length;
    result.received += response.records.length;
    if (!response.more && outbox.length === queued.length) return result;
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
  /** Each picture's details; the image itself is `dataUrl` when this device holds a copy. */
  pictures: (Omit<Picture, "blob" | "uploaded" | "purged"> & { dataUrl: string | null })[];
  notes: DayNote[];
  claudeLog: ClaudeLog[];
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
    pictures: await Promise.all(
      (await db.pictures.toArray()).map(async ({ blob, uploaded: _u, purged: _p, ...rest }) => ({
        ...rest,
        dataUrl: blob ? await blobToDataUrl(blob) : null,
      })),
    ),
    notes: await db.notes.toArray(),
    claudeLog: await db.claudeLog.toArray(),
  };
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  // Chunks keep String.fromCharCode under the argument limit for a picture of a few hundred KB.
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type};base64,${btoa(binary)}`;
}
