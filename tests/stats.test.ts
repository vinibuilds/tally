import { describe, expect, it } from "vitest";
import { SEED_COMPLETIONS, SEED_TASKS } from "../src/lib/seed";
import {
  areaSplit,
  bucketsFor,
  type Ctx,
  habitStats,
  habitsOf,
  monthGrid,
  tallyDays,
} from "../src/lib/stats";
import type { Completion } from "../src/lib/types";

const seedCtx = (today: string, extra: Completion[] = []): Ctx => ({
  tasks: SEED_TASKS,
  completions: [...SEED_COMPLETIONS, ...extra],
  today,
  dayStart: "04:00",
});

const byTitle = (ctx: Ctx) =>
  Object.fromEntries(habitsOf(ctx).map((t) => [t.title, habitStats(t, ctx)]));

const tick = (taskId: string, day: string): Completion => ({
  id: `x-${taskId}-${day}`,
  taskId,
  day,
  doneAt: 0,
  note: "",
  undoneAt: null,
});

// Intent: the plan's expected numbers on Wed 16 Dec 2026, from the seed history.
describe("seed progress on 16 Dec 2026", () => {
  const ctx = seedCtx("2026-12-16");

  it("Gym and Instagram: 2 ticked days, one miss forgiven, at risk", () => {
    const s = byTitle(ctx);
    for (const name of ["Gym", "Post on Instagram"]) {
      expect([s[name]?.streak, s[name]?.best, s[name]?.atRisk]).toEqual([2, 2, true]);
    }
  });

  it("Jiu-jitsu: 1 in a row, not at risk (Wed is still open)", () => {
    const s = byTitle(ctx)["Jiu-jitsu"];
    expect([s?.streak, s?.best, s?.atRisk]).toEqual([1, 1, false]);
  });

  it("overall 5 of 7 planned days done since 13 Dec; today's open items are not counted", () => {
    const t = tallyDays(ctx, ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"]);
    expect([t.done, t.resolved, t.planned]).toEqual([5, 7, 10]);
  });

  it("habit rows count x of y over 30 days from the first tracked day", () => {
    const s = byTitle(ctx);
    expect([s.Gym?.done30, s.Gym?.due30]).toEqual([2, 3]);
    expect([s["Jiu-jitsu"]?.done30, s["Jiu-jitsu"]?.due30]).toEqual([1, 1]);
  });

  it("week bars: days before tracking are untracked, 15 Dec is a plain miss, today is open", () => {
    const b = bucketsFor("week", ctx);
    expect(b.map((x) => x.state)).toEqual([
      "untracked",
      "untracked",
      "untracked",
      "tracked",
      "tracked",
      "tracked",
      "tracked",
    ]);
    expect(b.map((x) => `${x.done}/${x.planned}`).slice(3)).toEqual(["2/2", "3/3", "0/2", "0/3"]);
  });

  it("area split puts Gym in Routine and Instagram, Jiu-jitsu in Hobby; Work is empty", () => {
    const a = areaSplit("week", ctx);
    expect([a.routine.done, a.routine.resolved]).toEqual([2, 3]);
    expect([a.hobby.done, a.hobby.resolved]).toEqual([3, 4]);
    expect(a.work.planned).toBe(0);
  });

  it("calendar marks 15 Dec as missed, 14 Dec as all done, 16 Dec as open, earlier days untracked", () => {
    const cells = monthGrid("2026-12-01", ctx).filter((c) => c !== null);
    const state = (d: number) =>
      cells.find((c) => c.day === `2026-12-${String(d).padStart(2, "0")}`)?.state;
    expect([state(12), state(13), state(14), state(15), state(16), state(17)]).toEqual([
      "untracked",
      "all",
      "all",
      "missed",
      "open",
      "untracked",
    ]);
  });
});

// Intent: forgiving streaks - one miss is allowed, two in a row end the run, and the app never says "lost".
describe("forgiving streak", () => {
  it("ticking Gym on 16 Dec after the 15th miss gives 3 and clears the risk", () => {
    const s = byTitle(seedCtx("2026-12-16", [tick("seed-gym", "2026-12-16")])).Gym;
    expect([s?.streak, s?.atRisk]).toEqual([3, false]);
  });

  it("a second miss in a row ends the run but keeps the best", () => {
    const s = byTitle(seedCtx("2026-12-17")).Gym;
    expect([s?.streak, s?.best, s?.atRisk]).toEqual([0, 2, false]);
  });

  it("a later tick starts a new run", () => {
    const s = byTitle(seedCtx("2026-12-18", [tick("seed-gym", "2026-12-18")])).Gym;
    expect([s?.streak, s?.best]).toEqual([1, 2]);
  });
});

describe("year buckets", () => {
  it("gives 12 months ending in the current one, only December tracked", () => {
    const b = bucketsFor("year", seedCtx("2026-12-16"));
    expect(b).toHaveLength(12);
    expect(b[0]?.from).toBe("2026-01-01");
    expect(b.slice(0, 11).every((x) => x.state === "untracked")).toBe(true);
    expect(b[11]).toMatchObject({ state: "tracked", done: 5, resolved: 7, isCurrent: true });
  });
});
