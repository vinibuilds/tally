// Usage: pnpm check:live <https-url>. Headless Chromium: page loads, manifest is installable,
// the service worker controls the page, and the app still renders offline after one visit.
import { chromium } from "@playwright/test";

const url = process.argv[2];
if (!url?.startsWith("https://") && !url?.startsWith("http://localhost")) {
  console.error("Usage: pnpm check:live https://your-site");
  process.exit(1);
}

const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "allow" });
const page = await context.newPage();
const fail = (m) => {
  console.error(`FAIL: ${m}`);
  process.exit(1);
};

const res = await page.goto(url);
if (!res?.ok()) fail(`page answered ${res?.status()}`);
await page.getByRole("heading", { name: "Do this first" }).waitFor();
console.log("ok: page loads over https");

const manifestUrl = await page.locator('link[rel="manifest"]').getAttribute("href");
if (!manifestUrl) fail("no manifest link");
const m = await (await context.request.get(new URL(manifestUrl, url).href)).json();
const sizes = (m.icons ?? []).map((i) => i.sizes);
const checks = {
  name: !!(m.name || m.short_name),
  start_url: !!m.start_url,
  display: ["standalone", "fullscreen", "minimal-ui"].includes(m.display),
  icon192: sizes.includes("192x192"),
  icon512: sizes.includes("512x512"),
};
for (const [k, v] of Object.entries(checks)) if (!v) fail(`manifest check ${k}`);
console.log("ok: manifest installable", JSON.stringify(checks));

await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload();
if (!(await page.evaluate(() => !!navigator.serviceWorker.controller)))
  fail("service worker not controlling");
console.log("ok: service worker controls the page");

await context.setOffline(true);
await page.reload();
await page.getByRole("heading", { name: "Do this first" }).waitFor();
console.log("ok: works offline after one visit");
await browser.close();
