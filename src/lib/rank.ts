import { addDays, dayKey, parseClock } from "./day";
import { activeCompletion, importanceOn, isScheduled, timeOn } from "./recurrence";
import { habitStats } from "./stats";
import type { Completion, Settings, Task } from "./types";

export type Step = 1 | 2 | 3 | 4;

export type Reason =
  | { kind: "fixedTime"; time: string; inMinutes: number }
  | { kind: "dontMissTwice"; streak: number }
  | { kind: "deadlineToday" }
  | { kind: "scheduledToday" }
  | { kind: "value"; weight: 1 | 2 | 3; minutes: number };

export interface Ranked {
  task: Task;
  step: Step;
  reason: Reason;
  time: string | null;
}

export interface RankInput {
  tasks: Task[];
  completions: Completion[];
  day: string;
  /** Minutes since midnight; null when looking at a past day, which switches off every clock-based rule. */
  nowMinutes: number | null;
  settings: Pick<Settings, "peakStart" | "peakEnd" | "dayStart">;
}

export const DEFAULT_MINUTES = 30;
export const SOON_MINUTES = 60;
/** At or below this, a task counts as "light" and rises once peak hours are over. */
export const LIGHT_MINUTES = 15;
const LOOKBACK_DAYS = 14;

/** Last day before `day` on which a recurring task was scheduled and already existed. */
export function lastScheduledBefore(task: Task, day: string, dayStart: string): string | null {
  if (!task.weekdays) return null;
  const first = dayKey(new Date(task.createdAt), dayStart);
  for (let i = 1; i <= LOOKBACK_DAYS; i++) {
    const d = addDays(day, -i);
    if (d < first) return null;
    if (isScheduled(task, d)) return d;
  }
  return null;
}

export function missedLastTime(
  task: Task,
  completions: Completion[],
  day: string,
  dayStart: string,
): boolean {
  const last = lastScheduledBefore(task, day, dayStart);
  return last !== null && !activeCompletion(completions, task.id, last);
}

const isDeepWork = (task: Task) => task.category === "study" || task.category === "work";

/** 0 rises first. Peak hours lift Study and Work; after peak, light tasks rise. */
function lift(
  task: Task,
  minutes: number,
  nowMinutes: number | null,
  s: RankInput["settings"],
): 0 | 1 {
  if (nowMinutes === null) return 1;
  if (nowMinutes >= parseClock(s.peakStart) && nowMinutes <= parseClock(s.peakEnd)) {
    return isDeepWork(task) ? 0 : 1;
  }
  if (nowMinutes > parseClock(s.peakEnd)) return minutes <= LIGHT_MINUTES ? 0 : 1;
  return 1;
}

export function rank(input: RankInput): Ranked[] {
  const { tasks, completions, day, nowMinutes, settings } = input;
  const rows = tasks.map((task) => {
    const time = timeOn(task, day);
    const weight = importanceOn(task, day);
    const minutes = task.minutes > 0 ? task.minutes : DEFAULT_MINUTES;
    const until = time && nowMinutes !== null ? parseClock(time) - nowMinutes : null;

    let step: Step;
    let reason: Reason;
    if (time && until !== null && until <= SOON_MINUTES) {
      step = 1;
      reason = { kind: "fixedTime", time, inMinutes: until };
    } else if (task.weekdays && missedLastTime(task, completions, day, settings.dayStart)) {
      step = 2;
      reason = {
        kind: "dontMissTwice",
        streak: habitStats(task, { tasks, completions, today: day, dayStart: settings.dayStart })
          .streak,
      };
    } else if (task.deadline !== null && task.deadline <= day) {
      step = 3;
      reason = { kind: "deadlineToday" };
    } else if (task.weekdays) {
      step = 3;
      reason = { kind: "scheduledToday" };
    } else {
      step = 4;
      reason = { kind: "value", weight, minutes };
    }
    const ratio = weight / minutes;
    return { row: { task, step, reason, time } satisfies Ranked, ratio, minutes, until };
  });

  rows.sort((a, b) => {
    if (a.row.step !== b.row.step) return a.row.step - b.row.step;
    if (a.row.step === 1) {
      if ((a.until ?? 0) !== (b.until ?? 0)) return (a.until ?? 0) - (b.until ?? 0);
    } else {
      if (a.row.step === 3) {
        const da = a.row.task.deadline ?? "9999-12-31";
        const db = b.row.task.deadline ?? "9999-12-31";
        if (da !== db) return da < db ? -1 : 1;
      }
      const la = lift(a.row.task, a.minutes, nowMinutes, settings);
      const lb = lift(b.row.task, b.minutes, nowMinutes, settings);
      if (la !== lb) return la - lb;
      if (a.row.step === 4 && a.ratio !== b.ratio) return b.ratio - a.ratio;
    }
    if (a.minutes !== b.minutes) return a.minutes - b.minutes;
    return a.row.task.createdAt - b.row.task.createdAt;
  });
  return rows.map((r) => r.row);
}
