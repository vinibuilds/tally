import { expect, type Page, test } from "@playwright/test";

const PORT = process.env.E2E_PORT ?? "4173";

// Intent (FOCU-2 mcp): Supabase's OAuth server sends the owner to /oauth/consent to approve Claude.
// Supabase's own endpoints are stood in by routes; the page, its session handling and its redirects are real.
const AUTH = "http://localhost:54321/auth/v1/oauth/authorizations/abc123";
const DETAILS = {
  authorization_id: "abc123",
  redirect_uri: "https://claude.ai/api/mcp/auth_callback",
  client: { id: "c1", name: "Claude Code", uri: "https://claude.ai", logo_uri: "" },
  user: { id: "u", email: "owner@example.com" },
  scope: "openid email",
};

async function signedIn(page: Page, owner: { id: string; token: string }) {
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
}

const ownerOf = (index: number) => JSON.parse(process.env.E2E_USERS ?? "[]")[index];

test("asks before connecting Claude, and sends the owner back with the answer", async ({
  page,
}, testInfo) => {
  await signedIn(page, ownerOf(testInfo.repeatEachIndex));
  const decisions: unknown[] = [];
  await page.route(AUTH, (route) => route.fulfill({ json: DETAILS }));
  await page.route(`${AUTH}/consent`, (route) => {
    decisions.push(route.request().postDataJSON());
    return route.fulfill({ json: { redirect_url: `http://localhost:${PORT}/back?code=granted` } });
  });
  await page.route("**/back?**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>back in the app</p>" }),
  );

  await page.goto("/oauth/consent?authorization_id=abc123");
  await expect(page.getByText("Claude Code wants to use your Tally tasks.")).toBeVisible();
  await expect(page.getByText("openid email")).toBeVisible();
  await expect(page.getByText("you are sent to claude.ai.")).toBeVisible();
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(page).toHaveURL(`http://localhost:${PORT}/back?code=granted`);
  expect(decisions).toEqual([{ action: "approve" }]);
});

test("refusing sends a deny and nothing is approved", async ({ page }, testInfo) => {
  await signedIn(page, ownerOf(testInfo.repeatEachIndex));
  const decisions: unknown[] = [];
  await page.route(AUTH, (route) => route.fulfill({ json: DETAILS }));
  await page.route(`${AUTH}/consent`, (route) => {
    decisions.push(route.request().postDataJSON());
    return route.fulfill({
      json: { redirect_url: `http://localhost:${PORT}/back?error=access_denied` },
    });
  });
  await page.route("**/back?**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>refused</p>" }),
  );
  await page.goto("/oauth/consent?authorization_id=abc123");
  await page.getByRole("button", { name: "Don't allow" }).click();
  await expect(page).toHaveURL(`http://localhost:${PORT}/back?error=access_denied`);
  expect(decisions).toEqual([{ action: "deny" }]);
});

test("says so in plain words when there is no request or it cannot be read", async ({
  page,
}, testInfo) => {
  await signedIn(page, ownerOf(testInfo.repeatEachIndex));
  await page.goto("/oauth/consent");
  await expect(
    page.getByText("This page needs a request from an app such as Claude."),
  ).toBeVisible();

  await page.route(AUTH, (route) => route.fulfill({ status: 404, json: { error: "not_found" } }));
  await page.goto("/oauth/consent?authorization_id=abc123");
  await expect(page.getByRole("alert")).toHaveText(
    "The request could not be read. It may have expired.",
  );
});

test("offers sign-in when nobody is signed in", async ({ page }) => {
  await page.goto("/oauth/consent?authorization_id=abc123");
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow", exact: true })).toHaveCount(0);
});

test("a request that cannot be read can be tried again", async ({ page }, testInfo) => {
  await signedIn(page, ownerOf(testInfo.repeatEachIndex));
  let calls = 0;
  await page.route(AUTH, (route) =>
    ++calls === 1
      ? route.fulfill({ status: 500, json: { error: "down" } })
      : route.fulfill({ json: DETAILS }),
  );
  await page.goto("/oauth/consent?authorization_id=abc123");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Claude Code wants to use your Tally tasks.")).toBeVisible();
});

test("while the answer is on its way the buttons are off and a status shows", async ({
  page,
}, testInfo) => {
  await signedIn(page, ownerOf(testInfo.repeatEachIndex));
  await page.route(AUTH, (route) => route.fulfill({ json: DETAILS }));
  await page.route(`${AUTH}/consent`, async (route) => {
    await new Promise((ok) => setTimeout(ok, 800));
    return route.fulfill({ status: 500, json: { error: "down" } });
  });
  await page.goto("/oauth/consent?authorization_id=abc123");
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Sending your answer");
  await expect(page.getByRole("button", { name: "Allow", exact: true })).toBeDisabled();
  await expect(page.getByRole("alert")).toBeVisible();
});
