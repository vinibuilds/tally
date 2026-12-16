import { expect, test } from "@playwright/test";

// Intent: on Wed 16 Dec 2026 at 12:40 Instagram comes first with a reason, "Why first?" explains the
// ladder and its sources, and a routine's time answer puts it first when it is within the hour.
test("hero shows the reason, Why first lists sources, a cue time moves a routine to step 1", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  const hero = page.getByRole("region", { name: "Do this first" });
  await expect(hero.getByText("Post on Instagram")).toBeVisible();
  await expect(
    hero.getByText(/You missed it last time\. Doing it today keeps your 2-day streak/),
  ).toBeVisible();

  await hero.getByRole("button", { name: "Why first?" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("Don't miss twice")).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Lally et al. (2010)" })).toBeVisible();
  await page.keyboard.press("Escape");

  // The cue prompt asks the first routine once: answer it for Post on Instagram.
  const cue = page.getByRole("form", { name: "When will you do it?" });
  await expect(cue).toBeVisible();
  await cue.getByLabel("Time (optional)").fill("13:00");
  await cue.getByRole("button", { name: "Save" }).click();
  await expect(hero.getByText("Starts at 13:00, in 20 min")).toBeVisible();

  // "Not now" is an answer too, so the prompt does not come back after a reload.
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("button", { name: "Not now" }).click();
  await page.reload();
  await expect(page.getByRole("form", { name: "When will you do it?" })).toHaveCount(0);
});
