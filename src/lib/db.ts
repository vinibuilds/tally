import Dexie, { type EntityTable } from "dexie";
import type { Completion, Settings, Task } from "./types";

export interface Meta {
  key: string;
  value: string;
}

export type FocusDb = Dexie & {
  tasks: EntityTable<Task, "id">;
  completions: EntityTable<Completion, "id">;
  settings: EntityTable<Settings, "id">;
  meta: EntityTable<Meta, "key">;
};

export function createDb(name = "focus"): FocusDb {
  const db = new Dexie(name) as FocusDb;
  db.version(1).stores({
    tasks: "id, area, category, updatedAt",
    completions: "id, taskId, day, [taskId+day]",
    settings: "id",
    meta: "key",
  });
  return db;
}

export const db = createDb();
