import { describe, expect, it } from "vitest";
import { SEED_TASKS } from "../src/lib/seed";
import {
  type Change,
  changedFields,
  flatten,
  mergeChange,
  type SyncedRecord,
  unflatten,
} from "../src/lib/sync-core";
import type { Task } from "../src/lib/types";

const change = (fields: Change["fields"], t: number): Change => ({
  kind: "task",
  id: "x",
  fields,
  t,
});
const apply = (changes: Change[]) =>
  changes.reduce<SyncedRecord | undefined>((rec, c) => mergeChange(rec, c), undefined);

// Intent: tasks merge last-write-wins per field, in any arrival order.
describe("per-field last-write-wins", () => {
  const a = change({ title: "Gym", minutes: 60 }, 100);
  const b = change({ title: "Gym at 7", importance: 3 }, 200);
  const stale = change({ title: "Old title", minutes: 45 }, 50);

  it("keeps the newer value of a field and the untouched fields of the older write", () => {
    expect(apply([a, b])?.data).toEqual({ title: "Gym at 7", minutes: 60, importance: 3 });
  });

  it("gives the same record whichever write arrives first", () => {
    expect(apply([b, a])).toEqual(apply([a, b]));
    expect(apply([stale, b, a])).toEqual(apply([a, b, stale]));
  });

  it("breaks a tie on equal times the same way on every replica", () => {
    const x = change({ title: "Alpha" }, 100);
    const y = change({ title: "Beta" }, 100);
    expect(apply([x, y])?.data.title).toBe("Beta");
    expect(apply([y, x])?.data.title).toBe("Beta");
  });

  it("applying the same write twice changes nothing", () => {
    const once = apply([a, b]);
    expect(apply([a, b, a, b])).toEqual(once);
  });
});

// Intent: nested maps (per-day overrides, category areas) sync per entry, so two devices editing different days both keep their edit.
describe("flatten and unflatten", () => {
  it("round-trips a task with overrides", () => {
    const task: Task = {
      ...(SEED_TASKS[0] as Task),
      overrides: { "2026-12-16": { skip: true }, "2026-12-17": { time: "07:00" } },
    };
    expect(unflatten<Task>("task", flatten(task), task.id)).toEqual(task);
  });

  it("restores the empty override map of a task that has none", () => {
    const task = SEED_TASKS[0] as Task;
    expect(unflatten<Task>("task", flatten(task), task.id).overrides).toEqual({});
  });

  it("reports only the fields that changed", () => {
    const before = SEED_TASKS[0] as Task;
    const after = { ...before, title: "Gym!", overrides: { "2026-12-16": { skip: true } } };
    expect(changedFields(before, after)).toEqual({
      title: "Gym!",
      "overrides:2026-12-16": { skip: true },
    });
  });
});
