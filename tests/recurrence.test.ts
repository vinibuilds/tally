import { describe, expect, it } from "vitest";
import { isDueOn, isMissed, isScheduled, timeOn } from "../src/lib/recurrence";
import { SEED_COMPLETIONS, SEED_TASKS } from "../src/lib/seed";
import type { Task } from "../src/lib/types";

const gym = SEED_TASKS.find((t) => t.id === "seed-gym") as Task;
const bjj = SEED_TASKS.find((t) => t.id === "seed-jiujitsu") as Task;
const oneOff = (day: string): Task => ({ ...gym, id: "x", weekdays: null, day });

// Intent: Jiu-jitsu runs Monday, Wednesday and Friday; Gym runs every day.
describe("recurrence", () => {
  it("schedules Jiu-jitsu on Mon, Wed, Fri only", () => {
    const week = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"];
    expect(week.map((d) => isScheduled(bjj, d))).toEqual([true, false, true, false, true]);
  });
  it("schedules Gym on a Sunday", () => {
    expect(isScheduled(gym, "2026-12-13")).toBe(true);
  });
  it("does not schedule a deleted task", () => {
    expect(isScheduled({ ...gym, deletedAt: 1 }, "2026-12-16")).toBe(false);
  });
  it("honors a 'just today' skip and time override without touching other days", () => {
    const t: Task = { ...gym, overrides: { "2026-12-16": { skip: true, time: "18:00" } } };
    expect(isScheduled(t, "2026-12-16")).toBe(false);
    expect(isScheduled(t, "2026-12-17")).toBe(true);
    expect(timeOn({ ...gym, overrides: { "2026-12-16": { time: "18:00" } } }, "2026-12-16")).toBe(
      "18:00",
    );
    expect(timeOn(gym, "2026-12-16")).toBeNull();
  });
});

// Intent: Tue 15 Dec shows as missed until it is backfilled.
describe("missed days", () => {
  it("marks Gym missed on Tue 15 but not on Mon 14 or today", () => {
    expect(isMissed(gym, SEED_COMPLETIONS, "2026-12-15", "2026-12-16")).toBe(true);
    expect(isMissed(gym, SEED_COMPLETIONS, "2026-12-14", "2026-12-16")).toBe(false);
    expect(isMissed(gym, SEED_COMPLETIONS, "2026-12-16", "2026-12-16")).toBe(false);
  });
  it("clears the miss once the day is backfilled, and ignores undone ticks", () => {
    const back = {
      id: "b",
      taskId: "seed-gym",
      day: "2026-12-15",
      doneAt: 1,
      note: "",
      undoneAt: null,
    };
    expect(isMissed(gym, [...SEED_COMPLETIONS, back], "2026-12-15", "2026-12-16")).toBe(false);
    expect(
      isMissed(gym, [...SEED_COMPLETIONS, { ...back, undoneAt: 2 }], "2026-12-15", "2026-12-16"),
    ).toBe(true);
  });
  it("does not call a skipped or non-scheduled day missed", () => {
    expect(isMissed(bjj, SEED_COMPLETIONS, "2026-12-15", "2026-12-16")).toBe(false);
  });
});

describe("one-offs", () => {
  it("carry over to today until done", () => {
    const t = oneOff("2026-12-14");
    expect(isDueOn(t, [], "2026-12-16", "2026-12-16")).toBe(true);
    expect(
      isDueOn(
        t,
        [{ id: "c", taskId: "x", day: "2026-12-15", doneAt: 1, note: "", undoneAt: null }],
        "2026-12-16",
        "2026-12-16",
      ),
    ).toBe(false);
  });
  it("do not appear on days before they were planned", () => {
    expect(isDueOn(oneOff("2026-12-16"), [], "2026-12-15", "2026-12-16")).toBe(false);
  });
});
