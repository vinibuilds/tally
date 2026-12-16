import { type Browser, expect, type Page, test } from "@playwright/test";

// Intent (FOCU-2 sync): one journey across two browser contexts. The test session below stands in
// for a Google or GitHub sign-in; the server checks its signature exactly as it would a Supabase token.
async function signedInDevice(
  browser: Browser,
  owner: { id: string; token: string },
): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.addInitScript(
    ([jwt, id]) => {
      localStorage.setItem(
        "sb-localhost-auth-token",
        JSON.stringify({
          access_token: jwt,
          refresh_token: "unused",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: {
            id,
            email: "owner@example.com",
            aud: "authenticated",
            app_metadata: {},
            user_metadata: {},
            created_at: "",
          },
        }),
      );
    },
    [owner.token, owner.id],
  );
  await page.goto("/");
  // Offline reloads need the service worker to control the page.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  return page;
}

const status = (page: Page) => page.locator("[data-sync]");

test("two phones: offline edits survive, then both show everything", async ({
  browser,
}, testInfo) => {
  const owner = JSON.parse(process.env.E2E_USERS ?? "[]")[testInfo.repeatEachIndex];
  const a = await signedInDevice(browser, owner);
  const b = await signedInDevice(browser, owner);
  await expect(status(a)).toHaveText("Synced");
  await expect(status(b)).toHaveText("Synced");

  // A ticks Gym online.
  await a.getByRole("button", { name: 'Mark "Gym" as done' }).last().click();
  await expect(status(a)).toHaveText("Synced");

  // B goes offline, adds a task and ticks Instagram. Nothing is lost on a reload.
  await b.context().setOffline(true);
  await b.keyboard.press("n");
  await b.getByRole("textbox").first().fill("Call mum");
  await b.getByRole("button", { name: "Add", exact: true }).click();
  await b.getByRole("button", { name: 'Mark "Post on Instagram" as done' }).last().click();
  await expect(status(b)).toHaveText("Saved on this phone, will sync");
  await b.reload();
  await expect(b.getByText("Call mum")).toBeVisible();
  await expect(status(b)).toHaveText("Saved on this phone, will sync");

  // Back online: B syncs, then A picks it up.
  await b.context().setOffline(false);
  await expect(status(b)).toHaveText("Synced", { timeout: 15_000 });
  await a.evaluate(() => window.dispatchEvent(new Event("online")));
  await a.reload();
  await expect(a.getByText("Call mum")).toBeVisible();
  await expect(
    a.getByRole("button", { name: 'Mark "Post on Instagram" as not done' }),
  ).toBeVisible();
  await b.reload();
  await expect(b.getByRole("button", { name: 'Mark "Gym" as not done' })).toBeVisible();
  await expect(status(a)).toHaveText("Synced");
  await expect(status(b)).toHaveText("Synced");
});

// Intent (FOCU-2 sync): "Export my data" saves everything as JSON, signed in or not.
test("Export my data downloads the tasks, completions and settings as JSON", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export my data" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^focus-export-\d{4}-\d{2}-\d{2}\.json$/);
  const { readFile } = await import("node:fs/promises");
  const data = JSON.parse(await readFile((await file.path()) ?? "", "utf8"));
  expect(data.app).toBe("focus");
  expect(data.tasks.map((t: { title: string }) => t.title).sort()).toEqual([
    "Gym",
    "Jiu-jitsu",
    "Post on Instagram",
  ]);
  expect(data.completions).toHaveLength(5);
  expect(data.settings[0].dayStart).toBe("04:00");
});
