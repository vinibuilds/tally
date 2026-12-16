// Captures the Today, Areas and Progress tabs at 390 and 1440 px, light and dark, into the folder given as argument.
import { chromium } from "@playwright/test";

const out = process.argv[2];
if (!out) throw new Error("usage: node scripts/prints.mjs <folder>");
const base = process.env.BASE_URL ?? "http://localhost:4173";
const browser = await chromium.launch();
for (const [name, width, height] of [
  ["390", 390, 844],
  ["1440", 1440, 900],
]) {
  for (const scheme of ["light", "dark"]) {
    const ctx = await browser.newContext({
      viewport: { width, height },
      colorScheme: scheme,
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date("2026-12-16T12:40:00") });
    await page.goto(base);
    await page.getByRole("heading", { name: "Do this first" }).waitFor();
    await page.screenshot({ path: `${out}/today-${name}-${scheme}.png` });
    if (width === 390) {
      await page.getByRole("button", { name: "Add a task" }).click();
      await page.getByLabel("What do you want to do?").fill("Call the dentist");
      await page.screenshot({ path: `${out}/add-${name}-${scheme}.png` });
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Yesterday" }).click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${out}/yesterday-${name}-${scheme}.png` });
    }
    await page.getByRole("button", { name: "Areas" }).click();
    await page.screenshot({ path: `${out}/areas-${name}-${scheme}.png` });
    await page.getByRole("button", { name: "Progress" }).click();
    await page.getByRole("heading", { name: "Last 7 days" }).waitFor();
    // A fixed phone tab bar would be stamped mid-page in a full-page capture; the desktop sidebar fits the window.
    if (width === 390)
      await page.addStyleTag({ content: "nav[aria-label=Main]{position:static!important}" });
    await page.screenshot({
      path: `${out}/progress-${name}-${scheme}.png`,
      fullPage: width === 390,
    });
    await ctx.close();
  }
}
await browser.close();
