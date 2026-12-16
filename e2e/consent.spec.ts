import { expect, type Page, test } from "@playwright/test";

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
    return route.fulfill({ json: { redirect_url: "http://localhost:4173/back?code=granted" } });
  });
  await page.route("**/back?**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>back in the app</p>" }),
  );

  await page.goto("/oauth/consent?authorization_id=abc123");
  await expect(page.getByText("Claude Code wants to use your Focus tasks.")).toBeVisible();
  await expect(page.getByText("openid email")).toBeVisible();
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(page).toHaveURL("http://localhost:4173/back?code=granted");
  expect(decisions).toEqual([{ action: "approve" }]);
});

test("refusing sends a deny and nothing is approved", async ({ page }, testInfo) => {
  await signedIn(page, ownerOf(testInfo.repeatEachIndex));
  const decisions: unknown[] = [];
  await page.route(AUTH, (route) => route.fulfill({ json: DETAILS }));
  await page.route(`${AUTH}/consent`, (route) => {
    decisions.push(route.request().postDataJSON());
    return route.fulfill({
      json: { redirect_url: "http://localhost:4173/back?error=access_denied" },
    });
  });
  await page.route("**/back?**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>refused</p>" }),
  );
  await page.goto("/oauth/consent?authorization_id=abc123");
  await page.getByRole("button", { name: "Don't allow" }).click();
  await expect(page).toHaveURL("http://localhost:4173/back?error=access_denied");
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
