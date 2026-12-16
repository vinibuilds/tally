import { describe, expect, it } from "vitest";
import { addDays, dayKey, weekdayOf } from "../src/lib/day";

// Intent: the day starts at 4:00 AM, so a 3:59 AM tick still belongs to the previous day.
describe("dayKey with a 4:00 AM day start", () => {
  it("keeps 03:59 on the previous day", () => {
    expect(dayKey(new Date(2026, 11, 16, 3, 59), "04:00")).toBe("2026-12-15");
  });
  it("starts the new day at 04:00 sharp", () => {
    expect(dayKey(new Date(2026, 11, 16, 4, 0), "04:00")).toBe("2026-12-16");
  });
  it("keeps late evening on the same day", () => {
    expect(dayKey(new Date(2026, 11, 16, 23, 59), "04:00")).toBe("2026-12-16");
  });
  it("crosses month and year boundaries", () => {
    expect(dayKey(new Date(2027, 0, 1, 2, 0), "04:00")).toBe("2026-12-31");
    expect(dayKey(new Date(2026, 2, 1, 0, 30), "04:00")).toBe("2026-02-28");
  });
  it("follows a different day start from settings", () => {
    expect(dayKey(new Date(2026, 11, 16, 5, 59), "06:00")).toBe("2026-12-15");
    expect(dayKey(new Date(2026, 11, 16, 6, 0), "06:00")).toBe("2026-12-16");
  });
});

describe("day keys", () => {
  it("knows 13 Dec 2026 is a Sunday and 16 Dec a Wednesday", () => {
    expect(weekdayOf("2026-12-13")).toBe(0);
    expect(weekdayOf("2026-12-16")).toBe(3);
  });
  it("adds and subtracts days across a month end", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-12-16", -1)).toBe("2026-12-15");
  });
});
