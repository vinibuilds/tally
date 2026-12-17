import { expect, test } from "@playwright/test";

// Intent (FOCU-16 plan, look; FOCU-38 plan, "marks: keep"): Today counts the day as tally marks, lit
// for what is done and dim for what is left, with "x of y" as text, shows this week's seven
// squares, and the fifth tick of a day draws the slash once.
test("ticking draws tally marks; the fifth tick draws the slash", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  const tally = page.getByRole("region", { name: "Today's tally" });
  await expect(tally.getByText("0 of 3 done")).toBeVisible();
  await expect(tally.getByRole("list", { name: "This week" }).getByRole("listitem")).toHaveCount(7);

  // With four added tasks the day has enough open items to reach five ticks.
  for (const title of ["Call mum", "Pay rent", "Buy bread", "Water plants"]) {
    await page.getByRole("button", { name: "Add a task" }).click();
    await page.getByLabel("What do you want to do?").fill(title);
    await page.getByRole("button", { name: "Add", exact: true }).click();
  }
  const ticks = page.getByRole("button", { name: /^Mark ".+" as done$/ });
  await expect(ticks).toHaveCount(8);
  for (let n = 0; n < 4; n++) await ticks.last().click();
  await expect(tally.locator("svg path.slash-draw")).toHaveCount(0);
  await expect(tally.locator("svg path.mark-lit")).toHaveCount(4);
  await expect(tally.locator("svg path.mark-dim")).toHaveCount(3);
  await ticks.last().click();
  await expect(tally.getByText("5 of 7 done")).toBeVisible();
  await expect(tally.locator("svg path.slash-draw")).toHaveCount(1);
  await expect(tally.locator("svg path.mark-lit")).toHaveCount(5);
  await expect(tally.locator("svg path.mark-dim")).toHaveCount(2);
});

// Intent (FOCU-16 plan, look): Add lives in the tab bar so nothing floats over the list, and n still adds.
test("Add sits in the tab bar and n opens it", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("button", { name: "Add a task" })).toBeVisible();
  await expect(nav.getByRole("button")).toHaveCount(4);
  await page.keyboard.press("n");
  await expect(page.getByRole("dialog").getByLabel("What do you want to do?")).toBeVisible();
});

// Intent: the plan asks for 44 px tap targets everywhere.
test("tab bar buttons and checks are at least 44 px", async ({ page }) => {
  await page.goto("/");
  const targets = page.getByRole("navigation", { name: "Main" }).getByRole("button");
  for (const box of await Promise.all((await targets.all()).map((b) => b.boundingBox()))) {
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
  const check = page.getByRole("button", { name: /^Mark ".+" as done$/ }).first();
  const box = await check.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect(box?.width).toBeGreaterThanOrEqual(44);
});

// Intent: the first open of a new day says "Yesterday's tally: N" once, and not again on a reload.
test("the first open of a day says yesterday's tally once", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-15T12:40:00") });
  await page.goto("/");
  await page.getByRole("button", { name: 'Mark "Gym" as done' }).last().click();
  await page.clock.setFixedTime(new Date("2026-12-16T09:00:00"));
  await page.reload();
  await expect(page.getByText("Yesterday's tally: 1")).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Yesterday's tally/)).toHaveCount(0);
});

// Intent: Progress opens with the year's total and a tapped day shows its tally marks.
test("a tapped day on the year grid shows its tally", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  await page.getByRole("button", { name: "Progress" }).click();
  const grid = page.getByRole("region", { name: "Tasks done" });
  const sq = grid.locator('[data-day="2026-12-14"]');
  await sq.scrollIntoViewIfNeeded();
  const box = await sq.boundingBox();
  if (!box) throw new Error("no square");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(grid.getByText("Monday 14 Dec: 3 tasks done")).toBeVisible();
  await expect(grid.locator("svg path.mark-lit")).not.toHaveCount(0);
});

// Intent (captain: mobile first, but a real desktop version too): at 1440 px the tab bar is a left
// sidebar and Today lays its Do this first card and its lists side by side.
test("desktop width moves the tabs to a sidebar and lays Today out in two columns", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  const nav = await page.getByRole("navigation", { name: "Main" }).boundingBox();
  expect(nav?.x).toBe(0);
  expect(nav?.width).toBeLessThan(300);
  expect(nav?.height).toBeGreaterThan(800);
  const hero = await page.getByRole("region", { name: "Do this first" }).boundingBox();
  const todo = await page.locator("section[aria-labelledby=todo-h]").boundingBox();
  expect(hero && todo && hero.x + hero.width <= todo.x).toBe(true);
});

// Intent (FOCU-38 plan, look): real blur only on the phone tab bar (22 px), sheets and the Settings
// dialog (28 px) and the dim layer behind them (3 px); the desktop rail is flat; no hard shadow.
test("blur sits on the phone tab bar, sheets and their dim layer only", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const filter = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).backdropFilter);
  expect(await filter("nav[aria-label=Main]")).toContain("blur(22px)");
  expect(await filter("h1")).toBe("none");
  expect(await filter('section[aria-label="Today\'s tally"]')).toBe("none");
  await page.getByRole("button", { name: "Settings" }).click();
  expect(await filter("[role=dialog]")).toContain("blur(28px)");
  expect(
    await page
      .locator("[data-state=open].scrim")
      .evaluate((el) => getComputedStyle(el).backdropFilter),
  ).toContain("blur(3px)");
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await filter("nav[aria-label=Main]")).toBe("none");
});

// Intent (FOCU-38 plan, look): the rail names its keys on desktop, and Settings is a centred
// two-column dialog of grouped cards.
test("desktop shows key hints and opens Settings as a centred dialog", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await expect(page.getByText("N adds a task")).toBeVisible();
  await expect(page.getByText("Space ticks the first one")).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  const box = await page.getByRole("dialog").boundingBox();
  if (!box) throw new Error("no dialog");
  expect(box.width).toBe(700);
  expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(2);
  const cards = await page.getByRole("dialog").locator(".card").all();
  const xs = new Set(
    (await Promise.all(cards.map((c) => c.boundingBox()))).map((b) => Math.round(b?.x ?? 0)),
  );
  expect(xs.size).toBe(2);
});

// Intent (FOCU-38 plan, look): the task page is a 440 px side panel on desktop.
test("the task page is a 440 px side panel on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page
    .getByRole("button", { name: /^Open / })
    .first()
    .click();
  const box = await page.getByRole("dialog").boundingBox();
  expect(box?.width).toBeCloseTo(440, 0);
});
