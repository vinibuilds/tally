import { db as defaultDb, type FocusDb } from "./db";
import { ALL_WEEKDAYS, type Completion, DEFAULT_SETTINGS, type Task } from "./types";

const T0 = Date.UTC(2026, 11, 14);

function habit(
  id: string,
  title: string,
  category: Task["category"],
  area: Task["area"],
  weekdays: number[],
  minutes: number,
): Task {
  return {
    id,
    title,
    category,
    area,
    weekdays,
    day: null,
    time: null,
    deadline: null,
    importance: 2,
    minutes,
    cue: "",
    notes: "",
    source: "local",
    externalId: null,
    project: null,
    overrides: {},
    createdAt: T0,
    updatedAt: T0,
    deletedAt: null,
  };
}

export const SEED_TASKS: Task[] = [
  habit("seed-gym", "Gym", "gym", "routine", ALL_WEEKDAYS, 60),
  habit("seed-instagram", "Post on Instagram", "instagram", "hobby", ALL_WEEKDAYS, 15),
  habit("seed-jiujitsu", "Jiu-jitsu", "jiujitsu", "hobby", [1, 3, 5], 90),
];

const done = (taskId: string, day: string, hour: number): Completion => ({
  id: `seed-${taskId}-${day}`,
  taskId,
  day,
  doneAt: Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00`),
  note: "",
  undoneAt: null,
});

export const SEED_COMPLETIONS: Completion[] = [
  done("seed-gym", "2026-12-13", 9),
  done("seed-gym", "2026-12-14", 9),
  done("seed-instagram", "2026-12-13", 18),
  done("seed-instagram", "2026-12-14", 18),
  done("seed-jiujitsu", "2026-12-14", 19),
];

/** Runs once per device: a flag keeps deleted seed tasks from coming back. */
export async function ensureSeed(db: FocusDb = defaultDb): Promise<boolean> {
  return db.transaction("rw", db.tasks, db.completions, db.settings, db.meta, async () => {
    if (await db.meta.get("seeded")) return false;
    await db.tasks.bulkAdd(SEED_TASKS);
    await db.completions.bulkAdd(SEED_COMPLETIONS);
    if (!(await db.settings.get("main"))) await db.settings.add(DEFAULT_SETTINGS);
    await db.meta.put({ key: "seeded", value: "1" });
    return true;
  });
}
