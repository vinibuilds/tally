import { db as defaultDb, type FocusDb } from "./db";
import type { Area, CategoryId, Completion, DayOverride, Task } from "./types";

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
  await db.tasks.add(task);
  return task;
}

export async function updateTask(id: string, patch: Partial<Task>, db: FocusDb = defaultDb) {
  await db.tasks.update(id, { ...patch, updatedAt: Date.now() });
}

/** "Just today" edit of a recurring task. */
export async function overrideDay(
  task: Task,
  day: string,
  patch: DayOverride,
  db: FocusDb = defaultDb,
) {
  await updateTask(
    task.id,
    { overrides: { ...task.overrides, [day]: { ...task.overrides[day], ...patch } } },
    db,
  );
}

export async function removeTask(id: string, db: FocusDb = defaultDb) {
  await updateTask(id, { deletedAt: Date.now() }, db);
}

export async function restoreTask(id: string, db: FocusDb = defaultDb) {
  await updateTask(id, { deletedAt: null }, db);
}

export async function tick(taskId: string, day: string, db: FocusDb = defaultDb): Promise<string> {
  const c: Completion = {
    id: crypto.randomUUID(),
    taskId,
    day,
    doneAt: Date.now(),
    note: "",
    undoneAt: null,
  };
  await db.completions.add(c);
  return c.id;
}

export async function untick(completionId: string, db: FocusDb = defaultDb) {
  await db.completions.update(completionId, { undoneAt: Date.now() });
}

export async function reTick(completionId: string, db: FocusDb = defaultDb) {
  await db.completions.update(completionId, { undoneAt: null });
}

export async function moveCategory(category: CategoryId, area: Area, db: FocusDb = defaultDb) {
  await db.transaction("rw", db.settings, db.tasks, async () => {
    const s = await db.settings.get("main");
    if (!s) return;
    await db.settings.put({ ...s, categoryAreas: { ...s.categoryAreas, [category]: area } });
    await db.tasks.where("category").equals(category).modify({ area, updatedAt: Date.now() });
  });
}
