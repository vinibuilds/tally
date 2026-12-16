import { expect, test } from "@playwright/test";

// Intent: the app works offline and keeps a tick across a reload (offline-first PWA).
test("load, go offline, tick Gym, reload, still ticked", async ({ page, context }) => {
  await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Wednesday/ })).toBeVisible();
  await expect(page.getByRole("button", { name: 'Mark "Gym" as done' }).first()).toBeVisible();

  // Wait until the service worker has precached the app and controls the page.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Do this first" })).toBeVisible();

  await page.getByRole("button", { name: 'Mark "Gym" as done' }).last().click();
  const done = page
    .getByRole("region", { name: /Done today/ })
    .or(page.locator("section[aria-labelledby=done-h]"));
  await expect(done.getByText("Gym")).toBeVisible();

  await page.reload();
  await expect(done.getByText("Gym")).toBeVisible();
  await expect(page.getByRole("button", { name: 'Mark "Gym" as not done' })).toBeVisible();
});
