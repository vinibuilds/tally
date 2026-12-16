import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/lib/db";
import { ensureSeed } from "../src/lib/seed";

let n = 0;
let db = createDb("seed-test-0");
beforeEach(() => {
  db = createDb(`seed-test-${++n}`);
});

// Intent: first run seeds Gym daily, Jiu-jitsu Mon/Wed/Fri, Instagram daily, and the 13-14 Dec history.
describe("first-run seed", () => {
  it("creates the three habits with the right schedule and length", async () => {
    await ensureSeed(db);
    const tasks = Object.fromEntries((await db.tasks.toArray()).map((t) => [t.title, t]));
    expect(tasks.Gym?.weekdays).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(tasks.Gym?.minutes).toBe(60);
    expect(tasks["Post on Instagram"]?.minutes).toBe(15);
    expect(tasks["Jiu-jitsu"]?.weekdays).toEqual([1, 3, 5]);
    expect(tasks["Jiu-jitsu"]?.minutes).toBe(90);
    expect(tasks.Gym?.area).toBe("routine");
    expect(tasks["Jiu-jitsu"]?.area).toBe("hobby");
  });

  it("records the history and nothing for Tue 15 Dec", async () => {
    await ensureSeed(db);
    const rows = (await db.completions.toArray()).map((c) => `${c.taskId}@${c.day}`).sort();
    expect(rows).toEqual([
      "seed-gym@2026-12-13",
      "seed-gym@2026-12-14",
      "seed-instagram@2026-12-13",
      "seed-instagram@2026-12-14",
      "seed-jiujitsu@2026-12-14",
    ]);
  });

  it("saves default settings: day starts 04:00, peak 07:30-12:30, English", async () => {
    await ensureSeed(db);
    const s = await db.settings.get("main");
    expect([s?.dayStart, s?.peakStart, s?.peakEnd, s?.language]).toEqual([
      "04:00",
      "07:30",
      "12:30",
      "en",
    ]);
  });

  it("runs once: a second start does not bring back a deleted seed task", async () => {
    expect(await ensureSeed(db)).toBe(true);
    await db.tasks.delete("seed-gym");
    expect(await ensureSeed(db)).toBe(false);
    expect(await db.tasks.count()).toBe(2);
  });
});
