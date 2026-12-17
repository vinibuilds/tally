import { db as defaultDb, type FocusDb } from "./db";
import { type Change, changedFields, flatten, type Kind } from "./sync-core";
import {
  type Area,
  type CategoryId,
  type ClaudeLog,
  type Completion,
  type DayOverride,
  MAX_PICTURE_BYTES,
  MAX_PICTURES_BYTES,
  type Picture,
  type Settings,
  type Task,
} from "./types";

export type TaskDraft = Pick<
  Task,
  | "title"
  | "category"
  | "area"
  | "weekdays"
  | "day"
  | "time"
  | "deadline"
  | "importance"
  | "minutes"
  | "cue"
  | "notes"
>;

/**
 * Queue what changed so the next sync sends it. Callers run this inside the same transaction as the
 * write, so a crash can never leave a saved change that the outbox does not know about.
 */
async function queue(
  db: FocusDb,
  kind: Kind,
  id: string,
  before: object | undefined,
  after: object,
  t: number,
) {
  const fields = changedFields(before, after);
  if (Object.keys(fields).length) await db.outbox.add({ kind, id, fields, t } satisfies Change);
}

export async function addTask(draft: TaskDraft, db: FocusDb = defaultDb): Promise<Task> {
  const now = Date.now();
  const task: Task = {
    ...draft,
    id: crypto.randomUUID(),
    source: "local",
    externalId: null,
    project: null,
    overrides: {},
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  await db.transaction("rw", db.tasks, db.outbox, async () => {
    await db.tasks.add(task);
    await queue(db, "task", task.id, undefined, task, now);
  });
  return task;
}

export async function updateTask(id: string, patch: Partial<Task>, db: FocusDb = defaultDb) {
  await db.transaction("rw", db.tasks, db.outbox, async () => {
    const before = await db.tasks.get(id);
    if (!before) return;
    const now = Date.now();
    const after = { ...before, ...patch, updatedAt: now };
    await db.tasks.put(after);
    await queue(db, "task", id, before, after, now);
  });
}

/** "Just today" edit of a recurring task. */
export async function overrideDay(
  task: Task,
  day: string,
  patch: DayOverride,
  db: FocusDb = defaultDb,
) {
  await db.transaction("rw", db.tasks, db.outbox, async () => {
    // Read inside the transaction so a sync that landed another day's override is kept.
    const current = (await db.tasks.get(task.id)) ?? task;
    await updateTask(
      task.id,
      { overrides: { ...current.overrides, [day]: { ...current.overrides[day], ...patch } } },
      db,
    );
  });
}

export async function removeTask(id: string, db: FocusDb = defaultDb) {
  await updateTask(id, { deletedAt: Date.now() }, db);
}

export async function restoreTask(id: string, db: FocusDb = defaultDb) {
  await updateTask(id, { deletedAt: null }, db);
}

export async function tick(taskId: string, day: string, db: FocusDb = defaultDb): Promise<string> {
  const now = Date.now();
  const c: Completion = {
    id: crypto.randomUUID(),
    taskId,
    day,
    doneAt: now,
    note: "",
    undoneAt: null,
  };
  await db.transaction("rw", db.completions, db.outbox, async () => {
    await db.completions.add(c);
    await queue(db, "completion", c.id, undefined, c, now);
  });
  return c.id;
}

async function setUndone(completionId: string, undoneAt: number | null, db: FocusDb) {
  await db.transaction("rw", db.completions, db.outbox, async () => {
    const before = await db.completions.get(completionId);
    if (!before) return;
    const after = { ...before, undoneAt };
    await db.completions.put(after);
    // An untick stamps its own moment; a re-tick must be newer than the untick it reverses.
    await queue(db, "completion", completionId, before, after, Date.now());
  });
}

export async function untick(completionId: string, db: FocusDb = defaultDb) {
  await setUndone(completionId, Date.now(), db);
}

export async function reTick(completionId: string, db: FocusDb = defaultDb) {
  await setUndone(completionId, null, db);
}

export async function saveSettings(
  current: Settings,
  patch: Partial<Settings>,
  db: FocusDb = defaultDb,
) {
  await db.transaction("rw", db.settings, db.outbox, async () => {
    const before = (await db.settings.get("main")) ?? current;
    const now = Date.now();
    const after = { ...before, ...patch, updatedAt: now };
    await db.settings.put(after);
    await queue(db, "settings", "main", before, after, now);
  });
}

/**
 * Stores the zone read from this device, only where none is set. It is queued at time 0, like a starting
 * value: a zone set by hand, here or on another device, always wins over it. Two automatic fills settle by value.
 */
export async function fillTimeZone(zone: string, db: FocusDb = defaultDb) {
  await db.transaction("rw", db.settings, db.outbox, async () => {
    const before = await db.settings.get("main");
    if (!before || before.timeZone) return;
    const after = { ...before, timeZone: zone };
    await db.settings.put(after);
    await queue(db, "settings", "main", before, after, 0);
  });
}

/** Asks for the account to be deleted; a daily job on the server does it 7 days later. Undo sets it back to null. */
export const requestAccountDeletion = (current: Settings, db: FocusDb = defaultDb) =>
  saveSettings(current, { deletionRequestedAt: Date.now() }, db);
export const undoAccountDeletion = (current: Settings, db: FocusDb = defaultDb) =>
  saveSettings(current, { deletionRequestedAt: null }, db);

export async function moveCategory(category: CategoryId, area: Area, db: FocusDb = defaultDb) {
  await db.transaction("rw", db.settings, db.tasks, db.outbox, async () => {
    const s = await db.settings.get("main");
    if (!s) return;
    const now = Date.now();
    const after = { ...s, categoryAreas: { ...s.categoryAreas, [category]: area }, updatedAt: now };
    await db.settings.put(after);
    await queue(db, "settings", "main", s, after, now);
    for (const task of await db.tasks.where("category").equals(category).toArray()) {
      const moved = { ...task, area, updatedAt: now };
      await db.tasks.put(moved);
      await queue(db, "task", task.id, task, moved, now);
    }
  });
}

export type PictureRefusal = "too-big" | "cap";

/**
 * Stores a resized picture on the task. Refuses, with the reason, when it alone passes 5 MB or the
 * person's pictures would pass 25 MB together; nothing is stored then.
 */
export async function addPicture(
  taskId: string,
  blob: Blob,
  db: FocusDb = defaultDb,
): Promise<{ picture: Picture } | { refused: PictureRefusal }> {
  if (blob.size > MAX_PICTURE_BYTES) return { refused: "too-big" };
  const now = Date.now();
  const picture: Picture = {
    id: crypto.randomUUID(),
    taskId,
    bytes: blob.size,
    createdAt: now,
    removedAt: null,
    blob,
    uploaded: false,
    purged: false,
  };
  return db.transaction("rw", db.pictures, db.outbox, async () => {
    const used = (await db.pictures.toArray())
      .filter((p) => p.removedAt === null)
      .reduce((n, p) => n + p.bytes, 0);
    if (used + blob.size > MAX_PICTURES_BYTES) return { refused: "cap" as const };
    await db.pictures.add(picture);
    await queue(db, "picture", picture.id, undefined, picture, now);
    return { picture };
  });
}

async function setRemoved(id: string, removedAt: number | null, db: FocusDb) {
  await db.transaction("rw", db.pictures, db.outbox, async () => {
    const before = await db.pictures.get(id);
    if (!before) return;
    const after = { ...before, removedAt };
    await db.pictures.put(after);
    await queue(db, "picture", id, before, after, Date.now());
  });
}

export const removePicture = (id: string, db: FocusDb = defaultDb) =>
  setRemoved(id, Date.now(), db);
export const restorePicture = (id: string, db: FocusDb = defaultDb) => setRemoved(id, null, db);

/** The person clears Claude's note for a day. The record stays, empty, so the clear syncs like any edit. */
export async function clearNote(day: string, db: FocusDb = defaultDb) {
  await db.transaction("rw", db.notes, db.outbox, async () => {
    const before = await db.notes.get(day);
    if (!before || before.text === "") return;
    const now = Date.now();
    const after = { ...before, text: "", updatedAt: now };
    await db.notes.put(after);
    await queue(db, "note", day, before, after, now);
  });
}

export interface UndoneClaude {
  id: string;
  /** For a change: the fields Undo restored, so taking it back re-applies only those. */
  fields?: string[];
}

/**
 * Reverse everything Claude changed for `day` that is not yet undone, newest first, with the app's own
 * rules: an added task is soft-deleted, a tick gets `undoneAt`, and a changed field gets its old value
 * back as a new write, unless the person has edited that field since. Returns the rows whose effect it applied; a row the
 * person had already reverted is only marked.
 */
export async function undoClaude(day: string, db: FocusDb = defaultDb): Promise<UndoneClaude[]> {
  return db.transaction("rw", db.tasks, db.completions, db.claudeLog, db.outbox, async () => {
    const rows = (await db.claudeLog.where("day").equals(day).toArray())
      .filter((r) => r.op !== "use" && r.undoneAt === null)
      .sort((a, b) => b.at - a.at);
    const applied: UndoneClaude[] = [];
    for (const row of rows) {
      const task = await db.tasks.get(row.taskId);
      if (row.op === "add") {
        if (task && task.deletedAt === null) {
          await removeTask(task.id, db);
          applied.push({ id: row.id });
        }
      } else if (row.op === "tick") {
        const c = row.completionId ? await db.completions.get(row.completionId) : undefined;
        if (c && c.undoneAt === null) {
          await untick(c.id, db);
          applied.push({ id: row.id });
        }
      } else if (row.op === "change" && task && row.before) {
        const current = flatten(task);
        const restore = Object.fromEntries(
          Object.entries(row.before).filter(
            ([k]) => JSON.stringify(current[k]) === JSON.stringify(row.after?.[k]),
          ),
        );
        if (Object.keys(restore).length) {
          await updateTask(task.id, restore, db);
          applied.push({ id: row.id, fields: Object.keys(restore) });
        }
      }
      const marked = { ...row, undoneAt: Date.now() };
      await db.claudeLog.put(marked);
      await queue(db, "claude", row.id, row, marked, marked.undoneAt);
    }
    return applied;
  });
}

/**
 * Take back an Undo: the given log rows are put back oldest first, the reverse of `undoClaude`. A changed
 * field is only re-applied while it still holds the restored value, so an edit made since is kept.
 */
export async function redoClaude(undone: UndoneClaude[], db: FocusDb = defaultDb) {
  await db.transaction("rw", db.tasks, db.completions, db.claudeLog, db.outbox, async () => {
    const fieldsOf = new Map(undone.map((u) => [u.id, u.fields]));
    const rows = (await Promise.all(undone.map((u) => db.claudeLog.get(u.id))))
      .filter((r): r is ClaudeLog => r !== undefined && r.undoneAt !== null)
      .sort((a, b) => a.at - b.at);
    for (const row of rows) {
      const task = await db.tasks.get(row.taskId);
      if (row.op === "add") {
        if (task && task.deletedAt !== null) await restoreTask(task.id, db);
      } else if (row.op === "tick") {
        const c = row.completionId ? await db.completions.get(row.completionId) : undefined;
        if (c && c.undoneAt !== null) await reTick(c.id, db);
      } else if (row.op === "change" && task && row.after && row.before) {
        const current = flatten(task);
        const reapply = Object.fromEntries(
          Object.entries(row.after).filter(
            ([k]) =>
              fieldsOf.get(row.id)?.includes(k) &&
              JSON.stringify(current[k]) === JSON.stringify(row.before?.[k]),
          ),
        );
        if (Object.keys(reapply).length) await updateTask(task.id, reapply, db);
      }
      const marked = { ...row, undoneAt: null };
      await db.claudeLog.put(marked);
      await queue(db, "claude", row.id, row, marked, Date.now());
    }
  });
}
