import { type Browser, expect, type Page, test } from "@playwright/test";

// Intent (FOCU-16 part open): anyone can make an account. The first screen asks to sign in but never
// locks anyone out, a signed-in device still opens offline, a person can ask for their account to be
// deleted (with Undo, no confirm dialog), and a privacy page says in plain words what Tally keeps.
const noSession = { cookies: [], origins: [] };

async function signedIn(browser: Browser, user: { id: string; token: string }): Promise<Page> {
  const context = await browser.newContext({ storageState: noSession });
  const page = await context.newPage();
  await page.addInitScript(
    ([jwt, id]) => {
      // Planted once: a later test step may swap it for an expired one, which a reload must not undo.
      if (localStorage.getItem("sb-localhost-auth-token")) return;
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
            email: "stranger@example.com",
            aud: "authenticated",
            app_metadata: {},
            user_metadata: {},
            created_at: "",
          },
        }),
      );
    },
    [user.token, user.id],
  );
  return page;
}

test.describe("with no session", () => {
  test.use({ storageState: noSession });

  test("the first screen asks to sign in, and Not now keeps the app working", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Keep score of your day" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with Google" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
    await page.getByRole("button", { name: "Not now, keep it on this device" }).click();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  });

  test("the privacy page needs no account and says what is kept, who sees it and how to delete", async ({
    page,
  }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "What Tally keeps" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Who sees it" })).toBeVisible();
    await expect(page.getByText("Only you.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Deleting it" })).toBeVisible();
  });
});

test("a signed-in device opens offline, fills in its time zone, and deletes with Undo", async ({
  browser,
}, testInfo) => {
  const user = JSON.parse(process.env.E2E_USERS ?? "[]")[testInfo.repeatEachIndex];
  const page = await signedIn(browser, user);
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Keep score of your day" })).toHaveCount(0);

  await page.getByRole("button", { name: "Settings" }).click();
  const deviceZone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  await expect(page.getByLabel("Your time zone")).toHaveValue(deviceZone);
  await page.getByLabel("Your time zone").fill("Pacific/Auckland");
  // The save is an IndexedDB write that settles after the input changes; a reload before it lands loses it.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<string | undefined>((done, fail) => {
            const open = indexedDB.open("focus");
            open.onerror = () => fail(open.error);
            open.onsuccess = () => {
              const get = open.result.transaction("settings").objectStore("settings").get("main");
              get.onsuccess = () => done(get.result?.timeZone);
              get.onerror = () => fail(get.error);
            };
          }),
      ),
    )
    .toBe("Pacific/Auckland");
  await page.reload();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByLabel("Your time zone")).toHaveValue("Pacific/Auckland");
  await page.getByLabel("Your time zone").fill("Nowhere/Land");
  await expect(page.getByText("That isn't a time zone name")).toBeVisible();

  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByText("Deleting in 7 days")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Delete my account" })).toBeVisible();
  await page.context().close();
});

// Intent (review of FOCU-16 part open): a phone that is signed in opens offline even after its 1-hour
// access token has expired, which supabase-js would keep retrying to refresh before giving up.
test("a signed-in device opens offline at once with an expired token", async ({
  browser,
}, testInfo) => {
  const user = JSON.parse(process.env.E2E_USERS ?? "[]")[testInfo.repeatEachIndex];
  const page = await signedIn(browser, user);
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(() => {
    const key = "sb-localhost-auth-token";
    const session = JSON.parse(localStorage.getItem(key) ?? "{}");
    session.expires_at = Math.floor(Date.now() / 1000) - 3600;
    localStorage.setItem(key, JSON.stringify(session));
  });
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible({ timeout: 5000 });
  await expect(page.getByRole("heading", { name: "Keep score of your day" })).toHaveCount(0);
  await page.context().close();
});
