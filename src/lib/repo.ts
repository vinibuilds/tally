import { db as defaultDb, type FocusDb } from "./db";
import { type Change, changedFields, type Kind } from "./sync-core";
import {
  type Area,
  type CategoryId,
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
