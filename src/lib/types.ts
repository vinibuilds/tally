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
