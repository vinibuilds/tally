export type Area = "work" | "routine" | "hobby";
export type CategoryId = "gym" | "jiujitsu" | "work" | "study" | "instagram" | "other";
export type Importance = 1 | 2 | 3;
export type Source = "local" | "notion" | "claude";

/** Per-day change to a recurring task: "just today" edits live here, never on the task itself. */
export interface DayOverride {
  skip?: boolean;
  time?: string | null;
  importance?: Importance;
}

export interface Task {
  id: string;
  title: string;
  category: CategoryId;
  area: Area;
  /** 0 = Sunday … 6 = Saturday. null means a one-off planned for `day`. */
  weekdays: number[] | null;
  /** Planned day key for a one-off; null for recurring tasks. */
  day: string | null;
  /** "HH:MM" fixed start time. */
  time: string | null;
  /** Day key of the deadline. */
  deadline: string | null;
  importance: Importance;
  minutes: number;
  cue: string;
  notes: string;
  source: Source;
  externalId: string | null;
  project: string | null;
  overrides: Record<string, DayOverride>;
  /** Set on a task Claude added: the id of the MCP call that wrote it. */
  batch?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

/** Append-only log; unticking sets `undoneAt` instead of removing the row. */
export interface Completion {
  id: string;
  taskId: string;
  day: string;
  doneAt: number;
  note: string;
  undoneAt: number | null;
  /** A progress note on a task that is not done: stored undone from the start, so no screen counts it as a tick. */
  log?: boolean;
  /** Absent for a tick made in the app. */
  source?: Source;
  /** The MCP call that wrote this completion. */
  batch?: string;
}

/** The one-line note for a day. Claude writes it; the person can clear it (empty text). */
export interface DayNote {
  /** The day key it belongs to. */
  id: string;
  text: string;
  by: "claude";
  /** When Claude wrote it. */
  at: number;
  updatedAt: number;
}

export const MAX_NOTE = 140;

/** Id of the single `claude` record that remembers when Claude last called a tool. */
export const CLAUDE_USE_ID = "last-use";

/**
 * What one Claude write did, with the old values it overwrote, so Undo can reverse it with the app's own
 * rules. `use` is a single row (id "last-use") that remembers when Claude last called any tool.
 */
export interface ClaudeLog {
  id: string;
  batch: string;
  op: "add" | "tick" | "change" | "use";
  taskId: string;
  /** For a tick: the completion it made. */
  completionId: string | null;
  /** Day key the change counts for on Today. */
  day: string;
  at: number;
  /** For a change: the fields it overwrote, with their earlier values. */
  before: Record<string, unknown> | null;
  /** For a change: the values it wrote, so Undo leaves a field alone that the person has edited since. */
  after: Record<string, unknown> | null;
  /** Set when Undo reversed this change. */
  undoneAt: number | null;
}

/**
 * A picture on a task, kept as a set like completions: removal sets `removedAt`, nothing is deleted.
 * `bytes`, `taskId`, `createdAt` and `removedAt` sync; `blob`, `uploaded` and `purged` belong to this device.
 */
export interface Picture {
  id: string;
  taskId: string;
  bytes: number;
  createdAt: number;
  removedAt: number | null;
  /** Null until this device has a copy (another device's picture, not yet opened). */
  blob: Blob | null;
  /** The copy in the private bucket exists. */
  uploaded: boolean;
  /** The removal reached the bucket and the local copy was dropped. */
  purged: boolean;
}

/** Largest picture, and most a person keeps, after resizing. Also enforced by the bucket's rules. */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
export const MAX_PICTURES_BYTES = 25 * 1024 * 1024;

export type Language = "en" | "pt-BR";

export interface Settings {
  id: "main";
  /** "HH:MM": the moment a new day starts. */
  dayStart: string;
  peakStart: string;
  peakEnd: string;
  language: Language;
  categoryAreas: Record<CategoryId, Area>;
  /** IANA zone (such as "Europe/Berlin") the person lives in. Read from the device once, then editable; Claude's "today" uses it. */
  timeZone?: string;
  /** When the person asked to delete the account; the account goes 7 days later. Null or absent: not asked. */
  deletionRequestedAt?: number | null;
  /** When the settings last changed. Absent on a never-edited default, whose fields sync at time 0 and lose to any edit. */
  updatedAt?: number;
}

export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
export const AREAS: Area[] = ["work", "routine", "hobby"];
export const CATEGORIES: CategoryId[] = ["gym", "jiujitsu", "work", "study", "instagram", "other"];

export const DEFAULT_SETTINGS: Settings = {
  id: "main",
  dayStart: "04:00",
  peakStart: "07:30",
  peakEnd: "12:30",
  language: "en",
  categoryAreas: {
    gym: "routine",
    study: "routine",
    work: "work",
    jiujitsu: "hobby",
    instagram: "hobby",
    other: "routine",
  },
};
