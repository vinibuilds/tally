import { describe, expect, it } from "vitest";
import { completesFive, doneOn, tallyGroups } from "../src/lib/tally";

// Intent: the day count is tally marks in groups of five (FOCU-16 plan, "tally" look).
describe("tallyGroups", () => {
  it.each([
    [0, 0, 0],
    [4, 0, 4],
    [5, 1, 0],
    [7, 1, 2],
    [12, 2, 2],
  ])("%i marks are %i full bundles and %i strokes", (n, full, rest) => {
    expect(tallyGroups(n)).toEqual({ full, rest });
  });
});

// Intent: the slash is drawn once, when the fifth tick lands, never when a count is unticked or reloaded.
describe("completesFive", () => {
  it("is true only when the count rises onto a multiple of five", () => {
    expect(completesFive(4, 5)).toBe(true);
    expect(completesFive(9, 10)).toBe(true);
    expect(completesFive(3, 4)).toBe(false);
    expect(completesFive(5, 4)).toBe(false);
    expect(completesFive(5, 5)).toBe(false);
    expect(completesFive(0, 0)).toBe(false);
  });
});

// Intent: "Yesterday's tally: N" counts each task once, skipping unticked and deleted ones.
describe("doneOn", () => {
  const live = new Set(["a", "b"]);
  const c = (taskId: string, day: string, undoneAt: number | null = null) => ({
    taskId,
    day,
    undoneAt,
  });
  it("counts a task once per day and ignores undone and deleted tasks", () => {
    const rows = [
      c("a", "2026-12-15"),
      c("a", "2026-12-15"),
      c("b", "2026-12-15", 99),
      c("gone", "2026-12-15"),
      c("b", "2026-12-14"),
    ];
    expect(doneOn(rows, live, "2026-12-15")).toBe(1);
  });
});
