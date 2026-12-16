import { describe, expect, it } from "vitest";
import { rank } from "../src/lib/rank";
import { SEED_COMPLETIONS, SEED_TASKS } from "../src/lib/seed";
import { DEFAULT_SETTINGS, type Task } from "../src/lib/types";

const WED = "2026-12-16";
const at = (h: number, m: number) => h * 60 + m;
const [gym, instagram, jiujitsu] = SEED_TASKS as [Task, Task, Task];
const oneOff = (p: Partial<Task>): Task => ({
  ...gym,
  weekdays: null,
  day: WED,
  createdAt: gym.createdAt + 1,
  ...p,
});
const order = (tasks: Task[], nowMinutes: number | null = at(12, 40), day = WED) =>
  rank({ tasks, completions: SEED_COMPLETIONS, day, nowMinutes, settings: DEFAULT_SETTINGS }).map(
    (r) => r.task.title,
  );
const stepOf = (task: Task, ...rest: Task[]) =>
  rank({
    tasks: [task, ...rest],
    completions: SEED_COMPLETIONS,
    day: WED,
    nowMinutes: at(12, 40),
    settings: DEFAULT_SETTINGS,
  }).find((r) => r.task.id === task.id)?.step;

// Intent: the seed's order on Wed 16 Dec 2026 at 12:40 (the accepted plan's test case).
describe("seeded order", () => {
  it("is Post on Instagram, Gym, Jiu-jitsu", () => {
    expect(order(SEED_TASKS)).toEqual(["Post on Instagram", "Gym", "Jiu-jitsu"]);
  });
  it("puts the missed habits in step 2 and the scheduled class in step 3", () => {
    expect([gym, instagram, jiujitsu].map((t) => stepOf(t))).toEqual([2, 2, 3]);
  });
});

// Intent: step 1, a fixed time starting within 60 minutes, earliest first.
describe("step 1: fixed time within 60 minutes", () => {
  const soon = oneOff({ id: "s", title: "Call at 13:30", time: "13:30" });
  const sooner = oneOff({ id: "s2", title: "Call at 13:10", time: "13:10" });
  const far = oneOff({ id: "f", title: "Call at 15:00", time: "15:00" });
  it("beats a missed habit", () => {
    expect(order([gym, soon])[0]).toBe("Call at 13:30");
  });
  it("orders earliest first", () => {
    expect(order([soon, sooner])).toEqual(["Call at 13:10", "Call at 13:30"]);
  });
  it("ignores a time more than 60 minutes away", () => {
    expect(stepOf(far)).toBe(4);
    expect(order([far, gym])[0]).toBe("Gym");
  });
  it("is off when looking at a past day", () => {
    expect(order([soon, gym], null)[0]).toBe("Gym");
  });
});

// Intent: step 2, don't miss twice.
describe("step 2: don't miss twice", () => {
  it("ranks a habit missed on its last scheduled day above a deadline due today", () => {
    const due = oneOff({ id: "d", title: "Due", deadline: WED });
    expect(order([due, gym])).toEqual(["Gym", "Due"]);
  });
  it("does not apply to a habit done on its last scheduled day", () => {
    expect(stepOf(jiujitsu)).toBe(3);
  });
  it("does not blame a habit for days before it existed", () => {
    const fresh: Task = { ...gym, id: "n", createdAt: Date.UTC(2026, 11, 16, 12) };
    expect(stepOf(fresh)).toBe(3);
  });
});

// Intent: step 3, due today, earliest deadline first.
describe("step 3: due today", () => {
  it("ranks a deadline today above the rest by value", () => {
    const due = oneOff({ id: "d", title: "Due", deadline: WED, importance: 1, minutes: 90 });
    const big = oneOff({ id: "b", title: "Big", importance: 3, minutes: 15 });
    expect(order([big, due])).toEqual(["Due", "Big"]);
  });
  it("puts an overdue deadline before one due today", () => {
    const late = oneOff({ id: "l", title: "Late", deadline: "2026-12-15", minutes: 90 });
    const due = oneOff({ id: "d", title: "Due", deadline: WED, minutes: 15 });
    expect(order([due, late])).toEqual(["Late", "Due"]);
  });
});

// Intent: step 4, importance weight 1/2/3 divided by minutes (default 30).
describe("step 4: value per minute", () => {
  it("ranks 3 over 60 min (0.05) below 2 over 15 min (0.133)", () => {
    const a = oneOff({ id: "a", title: "A", importance: 3, minutes: 60 });
    const b = oneOff({ id: "b", title: "B", importance: 2, minutes: 15 });
    expect(order([a, b])).toEqual(["B", "A"]);
  });
  it("uses 30 minutes when the estimate is missing", () => {
    const a = oneOff({ id: "a", title: "A", importance: 1, minutes: 0 });
    const b = oneOff({ id: "b", title: "B", importance: 1, minutes: 20 });
    expect(order([a, b])).toEqual(["B", "A"]);
  });
  it("breaks ties by the shorter task, then the older one", () => {
    const long = oneOff({ id: "l", title: "long", importance: 2, minutes: 30, createdAt: 1 });
    const short = oneOff({ id: "s", title: "short", importance: 1, minutes: 15, createdAt: 9 });
    const old = oneOff({ id: "o", title: "old", importance: 1, minutes: 15, createdAt: 2 });
    expect(order([long, short, old])).toEqual(["old", "short", "long"]);
  });
});

// Intent: inside a step, peak hours lift Study and Work; after peak, light tasks rise.
describe("inside a step", () => {
  const study = oneOff({ id: "st", title: "Study", category: "study", importance: 1, minutes: 60 });
  const quick = oneOff({ id: "q", title: "Quick", importance: 3, minutes: 60 });
  it("lifts Study during peak hours even against a more important task", () => {
    expect(order([quick, study], at(9, 0))).toEqual(["Study", "Quick"]);
  });
  it("does not lift Study after peak hours", () => {
    expect(order([quick, study], at(14, 0))).toEqual(["Quick", "Study"]);
  });
  it("lifts a light task after peak hours", () => {
    const light = oneOff({ id: "li", title: "Light", importance: 1, minutes: 15 });
    const heavy = oneOff({ id: "h", title: "Heavy", importance: 3, minutes: 15 + 1 });
    expect(order([heavy, light], at(14, 0))).toEqual(["Light", "Heavy"]);
  });
  it("never lifts across steps", () => {
    const due = oneOff({ id: "d", title: "Due", deadline: WED, minutes: 90 });
    expect(order([study, due], at(9, 0))).toEqual(["Due", "Study"]);
  });
});

// Intent: every item carries a reason the hero card can show.
describe("reasons", () => {
  const reasonOf = (t: Task, ...rest: Task[]) =>
    rank({
      tasks: [t, ...rest],
      completions: SEED_COMPLETIONS,
      day: WED,
      nowMinutes: at(12, 40),
      settings: DEFAULT_SETTINGS,
    }).find((r) => r.task.id === t.id)?.reason;
  it("names the streak a missed habit protects", () => {
    expect(reasonOf(gym)).toEqual({ kind: "dontMissTwice", streak: 2 });
  });
  it("names the minutes until a fixed time", () => {
    expect(reasonOf(oneOff({ id: "s", time: "13:00" }))).toEqual({
      kind: "fixedTime",
      time: "13:00",
      inMinutes: 20,
    });
  });
});
