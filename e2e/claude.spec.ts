import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { expect, type Page, test } from "@playwright/test";

// Intent (FOCU-16 part claude): Claude's work shows on Today as one line with Undo, rows it added carry
// "via Claude", its day note sits above "Do this first", and Settings has a Claude section.
const owner = (index: number) => JSON.parse(process.env.E2E_USERS ?? "[]")[index];
const GRANTS = "http://localhost:54321/auth/v1/user/oauth/grants**";

async function signedIn(page: Page, who: { id: string; token: string }) {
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
    [who.token, who.id],
  );
}

async function asClaude(who: { token: string }) {
  const client = new Client({ name: "e2e", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("http://localhost:4181/api/mcp"), {
      requestInit: { headers: { authorization: `Bearer ${who.token}` } },
    }),
  );
  return (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args });
}

test("Claude's changes show as one line with Undo, a via mark and a note the person can clear", async ({
  page,
}, testInfo) => {
  const who = owner(testInfo.repeatEachIndex);
  await signedIn(page, who);
  await page.goto("/");
  await expect(page.locator("[data-sync]")).toHaveText("Synced");

  const call = await asClaude(who);
  await call("add_task", { title: "Book dentist" });
  await call("complete_task", { id: "seed-gym" });
  await call("update_task", { id: "seed-instagram", title: "Post a Reel" });
  await call("write_day_note", { text: "Calls until noon. Keep lunch free." });
  await page.reload();

  const line = page.locator("[data-claude-line]");
  await expect(line).toContainText("Claude added 1, ticked 1, changed 1");
  await expect(page.getByText("Post a Reel").first()).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "Book dentist" });
  await expect(row.locator("[data-via-claude]")).toHaveText("via Claude");
  const note = page.locator("[data-day-note]");
  await expect(note).toContainText("Calls until noon. Keep lunch free.");
  await expect(note).toContainText("Claude ·");
  await expect(page.getByRole("button", { name: 'Mark "Gym" as not done' })).toBeVisible();

  await line.getByRole("button", { name: "Undo" }).click();
  await expect(line).toHaveCount(0);
  await expect(page.getByText("Book dentist")).toHaveCount(0);
  await expect(page.getByText("Post a Reel")).toHaveCount(0);
  await expect(page.getByText("Post on Instagram").first()).toBeVisible();
  await expect(page.getByRole("button", { name: 'Mark "Gym" as done' }).first()).toBeVisible();
  await expect(page.locator("[data-sync]")).toHaveText("Synced");

  // The toast takes Undo back: the line, the task and the tick return.
  // Radix also announces the toast in a hidden live region, so the text alone matches twice.
  await page
    .locator("li")
    .filter({ hasText: "Claude's changes are undone" })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(line).toContainText("Claude added 1, ticked 1, changed 1");
  await expect(page.getByText("Post a Reel").first()).toBeVisible();
  await expect(page.getByText("Book dentist")).toBeVisible();
  await expect(page.getByRole("button", { name: 'Mark "Gym" as not done' })).toBeVisible();
  await line.getByRole("button", { name: "Undo" }).click();
  await expect(line).toHaveCount(0);

  await note.getByRole("button", { name: "Clear note" }).click();
  await expect(note).toHaveCount(0);
  await page.reload();
  await expect(page.locator("[data-day-note]")).toHaveCount(0);
  await expect(page.locator("[data-claude-line]")).toHaveCount(0);
});

test("Settings: signed out it explains the account; signed in it gives the address, how-tos and Disconnect", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  const section = page.locator("[data-claude-section]");
  await expect(section).toContainText("Make an account and Claude can read and plan your list.");
  await expect(section.getByRole("button", { name: "Copy" })).toHaveCount(0);
  await page.close();

  // A different account from the journey above, which already made Claude calls.
  const who = owner(15 + testInfo.repeatEachIndex);
  const signed = await context.newPage();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signedIn(signed, who);
  await signed.goto("/");
  await expect(signed.locator("[data-sync]")).toHaveText("Synced");
  await signed.getByRole("button", { name: "Settings" }).click();
  const claude = signed.locator("[data-claude-section]");
  const address = `${baseURL}/api/mcp`;
  await expect(claude.getByLabel("Address for Claude")).toHaveValue(address);
  await expect(claude).toContainText(`claude mcp add --transport http tally ${address}`);
  await expect(claude).toContainText("add a custom connector");
  await expect(claude.locator("[data-claude-last-used]")).toHaveText("Claude hasn't used it yet");
  await claude.getByRole("button", { name: "Copy" }).click();
  expect(await signed.evaluate(() => navigator.clipboard.readText())).toBe(address);

  const call = await asClaude(who);
  await call("what_next", {});
  await signed.reload();
  await signed.getByRole("button", { name: "Settings" }).click();
  await expect(signed.locator("[data-claude-last-used]")).toContainText("Claude last used it");

  const revoked: string[] = [];
  let failing = true;
  await signed.route(GRANTS, (route) => {
    const req = route.request();
    if (req.method() === "GET")
      return route.fulfill({
        json: [{ client: { id: "c1", name: "Claude Code" }, scopes: [], granted_at: "" }],
      });
    if (failing) return route.fulfill({ status: 500, json: { error: "down" } });
    revoked.push(new URL(req.url()).searchParams.get("client_id") ?? "");
    return route.fulfill({ status: 204, body: "" });
  });
  await signed.getByRole("button", { name: "Disconnect Claude" }).click();
  await expect(signed.getByRole("alert")).toContainText("Couldn't disconnect Claude.");
  failing = false;
  await signed.getByRole("button", { name: "Try again" }).click();
  await expect(
    signed.getByRole("status").filter({ hasText: "Claude is disconnected." }),
  ).toBeVisible();
  expect(revoked).toEqual(["c1"]);
});
