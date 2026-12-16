import { describe, expect, it } from "vitest";
import { rankTemporary } from "../src/lib/order";
import { SEED_TASKS } from "../src/lib/seed";
import type { Task } from "../src/lib/types";

const base = SEED_TASKS[0] as Task;
const mk = (p: Partial<Task>): Task => ({ ...base, ...p });
const titles = (ts: Task[], day = "2026-12-16") => rankTemporary(ts, day).map((r) => r.task.title);

// Intent: temporary order is fixed time, then due today, then importance (shorter, then older, on ties).
describe("temporary order", () => {
  it("puts a fixed time before a due-today task before an important one", () => {
    const list = [
      mk({ id: "a", title: "important", importance: 3 }),
      mk({ id: "b", title: "due", deadline: "2026-12-16" }),
      mk({ id: "c", title: "fixed", time: "18:00" }),
    ];
    expect(titles(list)).toEqual(["fixed", "due", "important"]);
  });
  it("orders fixed times earliest first", () => {
    const list = [
      mk({ id: "a", title: "late", time: "19:00" }),
      mk({ id: "b", title: "early", time: "08:00" }),
    ];
    expect(titles(list)).toEqual(["early", "late"]);
  });
  it("breaks importance ties by shorter task, then older", () => {
    const list = [
      mk({ id: "a", title: "long", minutes: 60 }),
      mk({ id: "b", title: "newer short", minutes: 15, createdAt: 5 }),
      mk({ id: "c", title: "older short", minutes: 15, createdAt: 1 }),
    ];
    expect(titles(list)).toEqual(["older short", "newer short", "long"]);
  });
  it("uses a just-today time override", () => {
    const list = [
      mk({ id: "a", title: "overridden", overrides: { "2026-12-16": { time: "09:00" } } }),
      mk({ id: "b", title: "plain", importance: 3 }),
    ];
    expect(titles(list)).toEqual(["overridden", "plain"]);
  });
});
