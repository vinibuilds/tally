import type { ClaudeLog, Completion, DayNote, Picture, Settings, Task } from "./types";

/** Most changes one request carries; larger outboxes go out over several rounds. */
export const MAX_CHANGES = 500;

/** Largest request body the server accepts; a device stops filling a batch before it passes this. */
export const MAX_REQUEST_BYTES = 1_000_000;

export type Kind = "task" | "completion" | "settings" | "picture" | "note" | "claude";
export const KINDS: readonly Kind[] = [
  "task",
  "completion",
  "settings",
  "picture",
  "note",
  "claude",
];
export type AnyRecord = Task | Completion | Settings | Picture | DayNote | ClaudeLog;
/** A record flattened to one level so every field can carry its own timestamp. */
export type Fields = Record<string, unknown>;

/** One device's write: these fields were set to these values at time `t`. */
export interface Change {
  kind: Kind;
  id: string;
  fields: Fields;
  t: number;
}

export interface SyncedRecord {
  kind: Kind;
  id: string;
  data: Fields;
  clock: Record<string, number>;
}

export interface SyncRequest {
  since: number;
  changes: Change[];
}

export interface SyncResponse {
  records: (SyncedRecord & { seq: number })[];
  cursor: number;
  more: boolean;
}

/** Maps that keep a per-day or per-category entry as its own field, so two devices touching different days never collide. */
const NESTED: Record<string, string> = { overrides: "overrides", categoryAreas: "categoryAreas" };

/** Fields that describe this device's copy of a record, never another device's. */
const LOCAL_ONLY = new Set(["blob", "uploaded", "purged"]);

export function flatten(record: AnyRecord): Fields {
  const out: Fields = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === "id" || LOCAL_ONLY.has(key)) continue;
    if (key in NESTED && value && typeof value === "object") {
      for (const [inner, v] of Object.entries(value)) out[`${key}:${inner}`] = v;
    } else out[key] = value;
  }
  return out;
}

/** Empty maps have no entries to flatten, so they are put back here; the UI reads them unconditionally. */
const EMPTY_MAPS: Record<Kind, string[]> = {
  task: ["overrides"],
  completion: [],
  settings: ["categoryAreas"],
  picture: [],
  note: [],
  claude: [],
};

export function unflatten<T>(kind: Kind, fields: Fields, id: string): T {
  const out: Record<string, unknown> = { id };
  for (const key of EMPTY_MAPS[kind]) out[key] = {};
  for (const [key, value] of Object.entries(fields)) {
    const at = key.indexOf(":");
    if (at > 0 && key.slice(0, at) in NESTED) {
      const outer = key.slice(0, at);
      out[outer] = { ...(out[outer] as object), [key.slice(at + 1)]: value };
    } else out[key] = value;
  }
  return out as T;
}

/** Fields whose value differs between two versions of a record. */
export function changedFields(before: object | undefined, after: object): Fields {
  const was = before ? flatten(before as Task) : {};
  const out: Fields = {};
  for (const [k, v] of Object.entries(flatten(after as Task))) {
    if (JSON.stringify(was[k]) !== JSON.stringify(v)) out[k] = v;
  }
  return out;
}

/**
 * True when write (t, value) beats the stored (clock, value) for one field.
 * Equal times fall back to comparing values, so every replica picks the same winner in any order.
 */
export function beats(t: number, value: unknown, storedT: number | undefined, stored: unknown) {
  if (storedT === undefined) return true;
  if (t !== storedT) return t > storedT;
  return JSON.stringify(value) > JSON.stringify(stored);
}

/** Last-write-wins per field. Completions use the same rule: an id is created once, and only `undoneAt` ever changes. */
export function mergeChange(current: SyncedRecord | undefined, change: Change): SyncedRecord {
  const data: Fields = { ...current?.data };
  const clock: Record<string, number> = { ...current?.clock };
  for (const [field, value] of Object.entries(change.fields)) {
    if (beats(change.t, value, clock[field], data[field])) {
      data[field] = value;
      clock[field] = change.t;
    }
  }
  return { kind: change.kind, id: change.id, data, clock };
}

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );

/** Same fields, values and times, whatever order the keys are in (Postgres jsonb reorders them). */
export function sameRecord(a: SyncedRecord, b: SyncedRecord): boolean {
  return stable(a.data) === stable(b.data) && stable(a.clock) === stable(b.clock);
}
