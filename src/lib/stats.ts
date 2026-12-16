import { addDays, dayKey, weekdayOf } from "./day";
import { activeCompletion, isDueOn } from "./recurrence";
import type { Area, Completion, Task } from "./types";

export type Range = "week" | "month" | "year";

export interface Ctx {
  tasks: Task[];
  completions: Completion[];
  today: string;
  dayStart: string;
}

/** Every key from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** First day a task counts for: its creation day, or an earlier logged completion (history backfill). */
export function trackStart(task: Task, ctx: Ctx): string {
  let start = dayKey(new Date(task.createdAt), ctx.dayStart);
  for (const c of ctx.completions) {
    if (c.taskId === task.id && c.undoneAt === null && c.day < start) start = c.day;
  }
  return start;
}

export type Slot = "done" | "missed" | "pending";

/** A planned occurrence of a task on a tracked day, or null when it does not count. */
export function slotOn(task: Task, ctx: Ctx, day: string, start: string): Slot | null {
  if (day < start || day > ctx.today) return null;
  if (!isDueOn(task, ctx.completions, day, ctx.today)) return null;
  if (activeCompletion(ctx.completions, task.id, day)) return "done";
  return day < ctx.today ? "missed" : "pending";
}

export interface HabitStats {
  task: Task;
  /** Ticked days in the current run; one miss is forgiven, two in a row end the run. */
  streak: number;
  best: number;
  /** One miss is already used: missing the next planned day would end the run. */
  atRisk: boolean;
  done30: number;
  due30: number;
}

export function habitStats(task: Task, ctx: Ctx): HabitStats {
  const start = trackStart(task, ctx);
  let run = 0;
  let best = 0;
  let misses = 0;
  let done30 = 0;
  let due30 = 0;
  const windowStart = addDays(ctx.today, -29);
  for (const day of daysBetween(start, ctx.today)) {
    const slot = slotOn(task, ctx, day, start);
    if (slot === null || slot === "pending") continue;
    if (slot === "done") {
      run++;
      misses = 0;
      best = Math.max(best, run);
    } else if (++misses >= 2) {
      run = 0;
    }
    if (day >= windowStart) {
      due30++;
      if (slot === "done") done30++;
    }
  }
  return { task, streak: run, best, atRisk: run > 0 && misses === 1, done30, due30 };
}

export function habitsOf(ctx: Ctx): Task[] {
  return ctx.tasks.filter((t) => t.deletedAt === null && t.weekdays !== null);
}

export interface Tally {
  done: number;
  /** Planned and finished-or-over, so today's open items are not yet counted against anyone. */
  resolved: number;
  /** Everything planned, today's open items included. */
  planned: number;
}

const empty = (): Tally => ({ done: 0, resolved: 0, planned: 0 });

function addSlot(t: Tally, slot: Slot) {
  t.planned++;
  if (slot === "done") t.done++;
  if (slot !== "pending") t.resolved++;
}

export function tallyDays(ctx: Ctx, days: string[], only?: (t: Task) => boolean): Tally {
  const out = empty();
  const live = ctx.tasks.filter((t) => t.deletedAt === null && (!only || only(t)));
  for (const task of live) {
    const start = trackStart(task, ctx);
    for (const day of days) {
      const slot = slotOn(task, ctx, day, start);
      if (slot) addSlot(out, slot);
    }
  }
  return out;
}

/** The first day anything was tracked; days before it draw as untracked rather than as misses. */
export function firstTracked(ctx: Ctx): string | null {
  let first: string | null = null;
  for (const t of ctx.tasks) {
    if (t.deletedAt !== null) continue;
    const s = trackStart(t, ctx);
    if (first === null || s < first) first = s;
  }
  return first;
}

export type BucketState = "untracked" | "none" | "tracked";

export interface Bucket extends Tally {
  key: string;
  from: string;
  to: string;
  state: BucketState;
  isCurrent: boolean;
}

const monthStart = (key: string) => `${key.slice(0, 8)}01`;

function monthsBack(today: string, n: number): string[] {
  const [y = 0, m = 1] = today.split("-").map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const idx = y * 12 + (m - 1) - i;
    out.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`);
  }
  return out;
}

function lastDayOfMonth(first: string): string {
  const [y = 0, m = 1] = first.split("-").map(Number);
  return addDays(`${m === 12 ? y + 1 : y}-${String((m % 12) + 1).padStart(2, "0")}-01`, -1);
}

export function bucketsFor(range: Range, ctx: Ctx): Bucket[] {
  const spans: [string, string][] =
    range === "week"
      ? daysBetween(addDays(ctx.today, -6), ctx.today).map((d) => [d, d])
      : range === "month"
        ? [3, 2, 1, 0].map((i): [string, string] => [
            addDays(ctx.today, -(i * 7 + 6)),
            addDays(ctx.today, -i * 7),
          ])
        : monthsBack(ctx.today, 12).map((f): [string, string] => [f, lastDayOfMonth(f)]);
  const first = firstTracked(ctx);
  return spans.map(([from, to]) => {
    // ISO day keys sort as dates, so the first of the two is the earlier.
    const end = [to, ctx.today].sort()[0] ?? to;
    const tally = tallyDays(ctx, daysBetween(from, end));
    const state: BucketState =
      first === null || end < first ? "untracked" : tally.planned === 0 ? "none" : "tracked";
    return {
      ...tally,
      key: from,
      from,
      to: end,
      state,
      isCurrent: from <= ctx.today && ctx.today <= to,
    };
  });
}

/** Days covered by a range, for the summary and the per-area split. */
export function rangeDays(range: Range, ctx: Ctx): string[] {
  const from =
    range === "week"
      ? addDays(ctx.today, -6)
      : range === "month"
        ? addDays(ctx.today, -27)
        : (monthsBack(ctx.today, 12)[0] ?? ctx.today);
  return daysBetween(from, ctx.today);
}

export function areaSplit(range: Range, ctx: Ctx): Record<Area, Tally> {
  const days = rangeDays(range, ctx);
  return {
    work: tallyDays(ctx, days, (t) => t.area === "work"),
    routine: tallyDays(ctx, days, (t) => t.area === "routine"),
    hobby: tallyDays(ctx, days, (t) => t.area === "hobby"),
  };
}

export type CellState = "untracked" | "none" | "all" | "some" | "missed" | "open";

export interface CalendarCell {
  day: string;
  tally: Tally;
  state: CellState;
}

/** Month grid, Monday first; leading and trailing blanks are null. */
export function monthGrid(monthFirst: string, ctx: Ctx): (CalendarCell | null)[] {
  const first = firstTracked(ctx);
  const lead = (weekdayOf(monthFirst) + 6) % 7;
  const cells: (CalendarCell | null)[] = Array.from({ length: lead }, () => null);
  for (const day of daysBetween(monthFirst, lastDayOfMonth(monthFirst))) {
    const tally = tallyDays(ctx, [day]);
    let state: CellState;
    if (day > ctx.today || first === null || day < first) state = "untracked";
    else if (tally.planned === 0) state = "none";
    else if (tally.done === tally.planned) state = "all";
    else if (day === ctx.today) state = tally.done > 0 ? "some" : "open";
    else state = tally.done > 0 ? "some" : "missed";
    cells.push({ day, tally, state });
  }
  return cells;
}

export type Level = 0 | 1 | 2 | 3 | 4;

export interface GridDay {
  day: string;
  /** Distinct tasks ticked for that day, one-offs included. */
  done: number;
  level: Level;
  tracked: boolean;
}

export interface YearGrid {
  /** 53 columns of Monday-to-Sunday days, the last one the current week; days after today are null. */
  weeks: (GridDay | null)[][];
  total: number;
}

/**
 * Done tasks per day for the last year, GitHub-style. It counts what got done, not what was
 * planned, so it never shows a miss: the month calendar keeps the planned-versus-done view.
 */
export function yearGrid(ctx: Ctx): YearGrid {
  const live = new Set(ctx.tasks.filter((t) => t.deletedAt === null).map((t) => t.id));
  const lead = (weekdayOf(ctx.today) + 6) % 7;
  const from = addDays(ctx.today, -(52 * 7 + lead));
  const ticked = new Map<string, Set<string>>();
  for (const c of ctx.completions) {
    if (c.undoneAt !== null || !live.has(c.taskId) || c.day < from || c.day > ctx.today) continue;
    const set = ticked.get(c.day) ?? new Set<string>();
    set.add(c.taskId);
    ticked.set(c.day, set);
  }
  let total = 0;
  let max = 0;
  for (const set of ticked.values()) {
    total += set.size;
    max = Math.max(max, set.size);
  }
  // A floor of 4 keeps 1, 2, 3 and 4 tasks on separate shades while counts are small.
  const scale = Math.max(4, max);
  const first = firstTracked(ctx);
  const weeks: (GridDay | null)[][] = [];
  for (let w = 0; w < 53; w++) {
    const week: (GridDay | null)[] = [];
    for (let d = 0; d < 7; d++) {
      const day = addDays(from, w * 7 + d);
      if (day > ctx.today) {
        week.push(null);
        continue;
      }
      const done = ticked.get(day)?.size ?? 0;
      const level = (done === 0 ? 0 : Math.ceil((done * 4) / scale)) as Level;
      week.push({ day, done, level, tracked: first !== null && day >= first });
    }
    weeks.push(week);
  }
  return { weeks, total };
}

export { monthStart };
