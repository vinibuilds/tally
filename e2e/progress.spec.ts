import { expect, test } from "@playwright/test";

// Intent: on the seed at 16 Dec 2026, Progress shows Gym and Post on Instagram at 2 in a row and at risk,
// Jiu-jitsu 1 in a row, 5 of 7 done since 13 Dec, and untracked days drawn as untracked.
test("progress tab reads the seeded history", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  await page.getByRole("button", { name: "Progress" }).click();

  await expect(page.getByText("5 of 7 planned days done since 13 Dec")).toBeVisible();
  for (const name of ["Gym", "Post on Instagram"]) {
    const row = page.getByRole("listitem", { name, exact: true });
    await expect(row.getByText("2 in a row")).toBeVisible();
    await expect(row.getByText(/At risk/)).toBeVisible();
  }
  const jj = page.getByRole("listitem", { name: "Jiu-jitsu", exact: true });
  await expect(jj.getByText("1 in a row")).toBeVisible();
  await expect(jj.getByText(/At risk/)).toHaveCount(0);

  const bars = page.locator("#history-h").locator("xpath=ancestor::section").getByRole("listitem");
  await expect(bars.nth(0)).toHaveText(/Thursday 10 Dec: not tracked/);
  await expect(bars.nth(4)).toHaveText(/Monday 14 Dec: 3 of 3 done/);
  await expect(bars.nth(5)).toHaveText(/Tuesday 15 Dec: 0 of 2 done/);

  await page.getByRole("button", { name: "Year" }).click();
  await expect(page.getByText("December 2026: 5 of 10 done")).toBeAttached();
  await expect(page.getByText("November 2026: not tracked")).toBeAttached();
  await expect(page.getByText(/lost/i)).toHaveCount(0);
});

// Intent: ticking on Today moves the streak - after ticking Gym on the 16th the risk goes away and the run is 3.
test("ticking Gym on Today clears the at-risk note", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  await page.getByRole("button", { name: 'Mark "Gym" as done' }).last().click();
  await page.getByRole("button", { name: "Progress" }).click();
  const row = page.getByRole("listitem", { name: "Gym", exact: true });
  await expect(row.getByText("3 in a row")).toBeVisible();
  await expect(row.getByText(/At risk/)).toHaveCount(0);
});

// Intent: the captain asked for GitHub's contribution squares for done tasks. On the seed the grid
// totals 5 ticks, opens on today, and a tap or an arrow key reads out that day's count.
test("year grid reads out done tasks per day", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  await page.getByRole("button", { name: "Progress" }).click();
  const grid = page.getByRole("region", { name: "Tasks done" });

  await expect(grid.locator("#year-total")).toHaveText("5tasks done in the last year");
  await expect(grid.getByText("Wednesday 16 Dec: 0 tasks done")).toBeVisible();
  // Taps land on the grid, which picks the square under them; a hollow square has no fill to hit.
  const tap = async (day: string) => {
    const square = grid.locator(`[data-day="${day}"]`);
    await square.scrollIntoViewIfNeeded();
    const box = await square.boundingBox();
    if (!box) throw new Error(`no square for ${day}`);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  await tap("2026-12-14");
  await expect(grid.getByText("Monday 14 Dec: 3 tasks done")).toBeVisible();
  await tap("2026-12-12");
  await expect(grid.getByText("Saturday 12 Dec: not tracked")).toBeVisible();
  await grid.getByRole("group", { name: /Tasks done per day/ }).press("ArrowDown");
  await expect(grid.getByText("Sunday 13 Dec: 2 tasks done")).toBeVisible();
});

// Intent: a tick on Today shows up in the year grid: today's square counts it and the total grows.
test("ticking Gym on Today adds to the year grid", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  await page.getByRole("button", { name: 'Mark "Gym" as done' }).last().click();
  await page.getByRole("button", { name: "Progress" }).click();
  const grid = page.getByRole("region", { name: "Tasks done" });
  await expect(grid.locator("#year-total")).toHaveText("6tasks done in the last year");
  await expect(grid.getByText("Wednesday 16 Dec: 1 task done")).toBeVisible();
});
