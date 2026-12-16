import { importanceOn, timeOn } from "./recurrence";
import type { Task } from "./types";

export type OrderReason = "fixedTime" | "dueToday" | "importance";

export interface Ranked {
  task: Task;
  reason: OrderReason;
  time: string | null;
}

/**
 * Temporary order until the evidence-based ladder lands:
 * fixed time first (earliest first), then due today, then importance.
 * Ties go to the shorter task, then the older one.
 */
export function rankTemporary(tasks: Task[], day: string): Ranked[] {
  const rows = tasks.map((task): Ranked => {
    const time = timeOn(task, day);
    const reason: OrderReason = time
      ? "fixedTime"
      : task.deadline === day
        ? "dueToday"
        : "importance";
    return { task, reason, time };
  });
  const tier = { fixedTime: 0, dueToday: 1, importance: 2 } as const;
  return rows.sort((a, b) => {
    if (tier[a.reason] !== tier[b.reason]) return tier[a.reason] - tier[b.reason];
    if (a.time && b.time && a.time !== b.time) return a.time < b.time ? -1 : 1;
    const imp = importanceOn(b.task, day) - importanceOn(a.task, day);
    if (imp !== 0) return imp;
    if (a.task.minutes !== b.task.minutes) return a.task.minutes - b.task.minutes;
    return a.task.createdAt - b.task.createdAt;
  });
}
