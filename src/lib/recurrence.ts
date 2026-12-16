import { weekdayOf } from "./day";
import type { Completion, Importance, Task } from "./types";

export function isScheduled(task: Task, day: string): boolean {
  if (task.deletedAt !== null) return false;
  if (task.overrides[day]?.skip) return false;
  if (task.weekdays) return task.weekdays.includes(weekdayOf(day));
  return task.day === day;
}

export function timeOn(task: Task, day: string): string | null {
  const o = task.overrides[day];
  return o && "time" in o ? (o.time ?? null) : task.time;
}

export function importanceOn(task: Task, day: string): Importance {
  return task.overrides[day]?.importance ?? task.importance;
}

export function activeCompletion(
  completions: Completion[],
  taskId: string,
  day: string,
): Completion | undefined {
  return completions.find((c) => c.taskId === taskId && c.day === day && c.undoneAt === null);
}

/**
 * A one-off planned for an earlier day and never finished stays on the list until done.
 * Only the current day carries them over; looking back at a past day shows what was planned then.
 */
export function isDueOn(
  task: Task,
  completions: Completion[],
  day: string,
  today: string,
): boolean {
  if (isScheduled(task, day)) return true;
  if (task.deletedAt !== null || task.weekdays || day !== today || !task.day || task.day >= day)
    return false;
  return !completions.some((c) => c.taskId === task.id && c.undoneAt === null);
}

/** Habit missed on `day`: scheduled, not done, and the day is over. */
export function isMissed(
  task: Task,
  completions: Completion[],
  day: string,
  today: string,
): boolean {
  return (
    day < today &&
    task.weekdays !== null &&
    isScheduled(task, day) &&
    !activeCompletion(completions, task.id, day)
  );
}
