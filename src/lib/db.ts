import Dexie, { type EntityTable } from "dexie";
import type { Change } from "./sync-core";
import type { ClaudeLog, Completion, DayNote, Picture, Settings, Task } from "./types";

export interface Meta {
  key: string;
  value: string;
}

/** A local write not yet confirmed by the server. */
export type OutboxRow = Change & { seq?: number };

export type FocusDb = Dexie & {
  tasks: EntityTable<Task, "id">;
  completions: EntityTable<Completion, "id">;
  settings: EntityTable<Settings, "id">;
  pictures: EntityTable<Picture, "id">;
  meta: EntityTable<Meta, "key">;
  outbox: EntityTable<OutboxRow, "seq">;
  notes: EntityTable<DayNote, "id">;
  claudeLog: EntityTable<ClaudeLog, "id">;
};

export function createDb(name = "focus"): FocusDb {
  const db = new Dexie(name) as FocusDb;
  db.version(1).stores({
    tasks: "id, area, category, updatedAt",
    completions: "id, taskId, day, [taskId+day]",
    settings: "id",
    meta: "key",
  });
  db.version(2).stores({ outbox: "++seq" });
  db.version(3).stores({ pictures: "id, taskId" });
  db.version(4).stores({ notes: "id", claudeLog: "id, day" });
  return db;
}

export const db = createDb();
