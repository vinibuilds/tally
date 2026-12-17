import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";

const PORT = process.env.E2E_PORT ?? "4173";

// Intent (new-tab ask): with the extension loaded, a new tab shows the Focus Today tab.
// The packaged extension points at the live site, so the copy under test points at the local
// build instead; nothing else differs.
test("a new tab opens Today with the extension loaded", async () => {
  const work = mkdtempSync(join(tmpdir(), "focus-ext-"));
  const ext = join(work, "extension");
  cpSync("extension", ext, { recursive: true });
  const js = join(ext, "newtab.js");
  const src = readFileSync(js, "utf8");
  const live = "https://tallymarks.vercel.app/";
  expect(src).toContain(live);
  writeFileSync(js, src.replace(live, `http://localhost:${PORT}/`));

  const context = await chromium.launchPersistentContext(join(work, "profile"), {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    // This build has sync, so a fresh profile is first asked to sign in; this journey is about the tab.
    await context.addInitScript(() => localStorage.setItem("tally.skipSignIn", "1"));
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto("chrome://newtab/");
    await expect(page).toHaveURL(`http://localhost:${PORT}/`);
    await expect(page.getByRole("heading", { name: "Do this first" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Mark ".+" as done$/ }).first()).toBeVisible();
  } finally {
    await context.close();
  }
});
