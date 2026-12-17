import type { JWTPayload } from "jose";
import { type Change, flatten, type Kind, unflatten } from "../lib/sync-core";
import {
  type ClaudeLog,
  type Completion,
  type DayNote,
  DEFAULT_SETTINGS,
  type Picture,
  type Settings,
  type Task,
} from "../lib/types";
import { actAs, type Sql, type Store, writeChange } from "./handler";
import { assertRoomIfGrew } from "./limits";

export interface FocusData {
  tasks: Task[];
  completions: Completion[];
  /** Details only: the images stay in the private bucket. */
  pictures: Omit<Picture, "blob" | "uploaded" | "purged">[];
  settings: Settings;
  notes: DayNote[];
  claudeLog: ClaudeLog[];
}

/** Runs `fn` as the signed-in user, so row-level security limits every statement to their own rows. */
export function asUser<T>(
  store: Store,
  claims: JWTPayload,
  fn: (sql: Sql) => Promise<T>,
): Promise<T> {
  return store.transaction(async (sql) => {
    await actAs(sql, claims);
    const result = await fn(sql);
    await assertRoomIfGrew(sql);
    return result;
  });
}

export async function loadAll(sql: Sql): Promise<FocusData> {
  const { rows } = await sql.query("select kind, id, data from focus.records order by seq");
  const data: FocusData = {
    tasks: [],
    completions: [],
    pictures: [],
    settings: DEFAULT_SETTINGS,
    notes: [],
    claudeLog: [],
  };
  for (const r of rows) {
    const kind = r.kind as Kind;
    const id = r.id as string;
    const fields = r.data as Record<string, unknown>;
    if (kind === "task") data.tasks.push(unflatten<Task>("task", fields, id));
    else if (kind === "completion")
      data.completions.push(unflatten<Completion>("completion", fields, id));
    else if (kind === "picture") data.pictures.push(unflatten("picture", fields, id));
    else if (kind === "note") data.notes.push(unflatten<DayNote>("note", fields, id));
    else if (kind === "claude") data.claudeLog.push(unflatten<ClaudeLog>("claude", fields, id));
    else if (id === "main") {
      const stored = unflatten<Settings>("settings", fields, id);
      data.settings = {
        ...DEFAULT_SETTINGS,
        ...stored,
        categoryAreas: { ...DEFAULT_SETTINGS.categoryAreas, ...stored.categoryAreas },
      };
    }
  }
  return data;
}

/** One write, stamped with the moment it happens so it merges like a write from a device. */
export function change(kind: Kind, id: string, record: object, t: number): Change {
  return { kind, id, fields: flatten(record as Task), t };
}

export { writeChange };
