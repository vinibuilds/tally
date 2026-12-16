import { expect, type Page, test } from "@playwright/test";

// Intent (address move, FOCU-16 part 4): the old address serves a small "Tally moved" page. A device
// with tasks and no account is offered sign-in so its list uploads first; a device with nothing, or
// one signed in with nothing waiting, goes straight to the new address.
const OLD = "https://focus-eta-one.vercel.app";
const PORT = process.env.E2E_PORT ?? "4173";
const NEW = "https://tallymarks.vercel.app/";

// vercel.app is on the browsers' HSTS preload list, so the old address cannot be mapped to the plain
// http preview server; its requests are fetched from the preview instead. No service worker runs there.
test.use({ serviceWorkers: "block" });

// A page left on screen keeps fetching while the test ends; without this a handler answers a closed request and fails the test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// The new address is a live site; the browser is only shown arriving there.
async function stubNewAddress(page: Page) {
  await page.route(`${OLD}/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    const response = await route.fetch({ url: `http://localhost:${PORT}${pathname}${search}` });
    await route.fulfill({ response });
  });
  await page.route("https://tallymarks.vercel.app/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>new address</title>" }),
  );
}

// Dexie names the database "focus" and stores version 2 as 20; this is that schema, written
// without opening the app so the old address finds a device that already held a list.
async function holdLocalTask(page: Page) {
  await page.goto(`${OLD}/manifest.webmanifest`);
  await page.evaluate(
    () =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open("focus", 20);
        open.onupgradeneeded = () => {
          const d = open.result;
          const tasks = d.createObjectStore("tasks", { keyPath: "id" });
          for (const i of ["area", "category", "updatedAt"]) tasks.createIndex(i, i);
          const done_ = d.createObjectStore("completions", { keyPath: "id" });
          for (const i of ["taskId", "day"]) done_.createIndex(i, i);
          done_.createIndex("[taskId+day]", ["taskId", "day"]);
          d.createObjectStore("settings", { keyPath: "id" });
          d.createObjectStore("meta", { keyPath: "key" });
          d.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
        };
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const d = open.result;
          const tx = d.transaction("tasks", "readwrite");
          tx.objectStore("tasks").put({
            id: "moved-1",
            title: "Pack for the trip",
            category: "other",
            area: "routine",
            weekdays: null,
            day: "2026-12-16",
            time: null,
            deadline: null,
            importance: 2,
            minutes: 20,
            cue: "",
            notes: "",
            source: "local",
            externalId: null,
            project: null,
            overrides: {},
            createdAt: 1,
            updatedAt: 1,
            deletedAt: null,
          });
          tx.oncomplete = () => {
            d.close();
            done();
          };
        };
      }),
  );
}

async function sessionFor(page: Page, owner: { id: string; token: string }) {
  await page.evaluate(
    ([jwt, id]) =>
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
      ),
    [owner.token, owner.id],
  );
}

test("a device with a list and no account is offered sign-in, then uploads before it leaves", async ({
  page,
}, testInfo) => {
  const owner = JSON.parse(process.env.E2E_USERS ?? "[]")[testInfo.repeatEachIndex];
  await stubNewAddress(page);
  await holdLocalTask(page);
  await page.goto(`${OLD}/`);

  await expect(page.getByRole("heading", { name: "Tally moved" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with GitHub" })).toBeVisible();
  await expect(page.getByRole("link", { name: /without signing in/ })).toHaveAttribute("href", NEW);
  expect(page.url()).toContain("focus-eta-one.vercel.app");

  await sessionFor(page, owner);
  await page.reload();
  await expect(page).toHaveURL(NEW);

  const res = await page.request.post("/api/sync", {
    headers: { authorization: `Bearer ${owner.token}` },
    data: { since: 0, changes: [] },
  });
  const { records } = await res.json();
  expect(records.map((r: { data: { title?: string } }) => r.data.title)).toContain(
    "Pack for the trip",
  );
});

test("a device that never used Tally goes straight to the new address", async ({ page }) => {
  await stubNewAddress(page);
  await page.goto(`${OLD}/`);
  await expect(page).toHaveURL(NEW);
});

test("when the upload fails the page stays and offers a retry", async ({ page }, testInfo) => {
  const owner = JSON.parse(process.env.E2E_USERS ?? "[]")[testInfo.repeatEachIndex];
  await stubNewAddress(page);
  await holdLocalTask(page);
  await page.route("**/api/sync", (route) => route.fulfill({ status: 500, body: "{}" }));
  await sessionFor(page, owner);
  await page.goto(`${OLD}/`);
  await expect(page.getByText("Your list didn't send yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(page.url()).toContain("focus-eta-one.vercel.app");
});
