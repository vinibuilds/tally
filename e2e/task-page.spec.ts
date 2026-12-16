import { expect, type Page, test } from "@playwright/test";

// Intent (task page spec): tapping a task's name opens its page; notes are Markdown with tickable steps,
// raw HTML stays text, web images never load, and pictures are shrunk to 1600 px WebP and can be removed with Undo.
const NOTES = [
  "# Plan",
  "",
  "- [ ] warm up",
  "- [ ] lift",
  "- [ ] stretch",
  "",
  "<script>alert(1)</script>",
  "",
  "![tracker](https://tracker.example/pixel.png)",
].join("\n");

async function openEdit(page: Page, name: string) {
  await page
    .getByRole("button", { name: `Open "${name}"` })
    .first()
    .click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
}

test("notes render as Markdown, steps tick into the text, and nothing leaves the device", async ({
  page,
}) => {
  const outside: string[] = [];
  await page.route("https://tracker.example/**", (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  await page.goto("/");
  await openEdit(page, "Gym");
  await page.getByLabel("Notes", { exact: true }).fill(NOTES);
  await expect(page.getByText("Markdown works")).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page.getByText("1/3")).toHaveCount(0);
  await page.getByRole("button", { name: 'Open "Gym"' }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Plan" })).toBeVisible();
  await expect(dialog.getByText("<script>alert(1)</script>")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Image from the web: tracker" })).toHaveAttribute(
    "rel",
    "noopener noreferrer",
  );
  await expect(dialog.locator("img")).toHaveCount(0);

  await dialog.getByRole("checkbox").first().click();
  await expect(dialog.getByRole("checkbox").first()).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByText("1/3")).toBeVisible();

  await openEdit(page, "Gym");
  await expect(page.getByLabel("Notes", { exact: true })).toHaveValue(
    NOTES.replace("- [ ] warm up", "- [x] warm up"),
  );
  expect(outside).toEqual([]);
});

test("ticking the check on the page ticks the task without leaving it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: 'Open "Gym"' }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: 'Mark "Gym" as done' }).click();
  await expect(dialog.getByRole("button", { name: 'Mark "Gym" as not done' })).toBeVisible();
  await expect(dialog).toBeVisible();
});

async function png(page: Page, width: number, height: number): Promise<Buffer> {
  const b64 = await page.evaluate(
    ([w = 1, h = 1]) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#d79921";
        ctx.fillRect(0, 0, w, h);
      }
      return c.toDataURL("image/png").split(",")[1] ?? "";
    },
    [width, height],
  );
  return Buffer.from(b64, "base64");
}

test("a picture is shrunk to 1600 px WebP, shows on the row, and removing it can be undone", async ({
  page,
}) => {
  await page.goto("/");
  await openEdit(page, "Gym");
  await page
    .getByLabel("Add picture", { exact: true })
    .setInputFiles({ name: "big.png", mimeType: "image/png", buffer: await png(page, 3200, 1600) });
  await expect(page.getByRole("button", { name: "Remove picture" })).toBeVisible();

  const stored = await page.evaluate(async () => {
    const open = indexedDB.open("focus");
    const db = await new Promise<IDBDatabase>((ok) => {
      open.onsuccess = () => ok(open.result);
    });
    const all = await new Promise<{ blob: Blob }[]>((ok) => {
      const r = db.transaction("pictures").objectStore("pictures").getAll();
      r.onsuccess = () => ok(r.result);
    });
    const bitmap = await createImageBitmap(all[0]?.blob as Blob);
    return { count: all.length, w: bitmap.width, h: bitmap.height, type: all[0]?.blob.type };
  });
  expect(stored).toEqual({ count: 1, w: 1600, h: 800, type: "image/webp" });

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("li img").first()).toBeVisible();

  await page.getByRole("button", { name: 'Open "Gym"' }).first().click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Picture 1 of 1" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Remove picture" }).click();
  await expect(page.getByRole("button", { name: "Remove picture" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Remove picture" })).toBeVisible();
});

test("on a wide screen the page is a side panel", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: 'Open "Gym"' }).first().click();
  const box = await page.getByRole("dialog").boundingBox();
  expect(box?.x).toBeGreaterThan(900);
  // Its slide-in settles within a fraction of a second.
  await expect
    .poll(async () => {
      const b = await page.getByRole("dialog").boundingBox();
      return Math.round((b?.x ?? 0) + (b?.width ?? 0));
    })
    .toBe(1440);
  expect(box?.height).toBeCloseTo(900, 0);
});
