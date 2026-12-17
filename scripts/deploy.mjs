// One-command deploy: build, package dist as a Vercel prebuilt output, upload, print the URL.
// Needs VERCEL_TOKEN in the environment; nothing is written to the repo except the gitignored .vercel folder.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const PROJECT = process.env.VERCEL_PROJECT ?? "focus";
const VERCEL = "vercel@latest";

if (!process.env.VERCEL_TOKEN) {
  console.error("VERCEL_TOKEN is not set. Create one at https://vercel.com/account/tokens.");
  process.exit(1);
}

function run(cmd, args, capture = false) {
  const r = spawnSync(cmd, args, {
    stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
    encoding: "utf8",
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
  return r.stdout;
}

// Without these the build ships with no sign-in, which would silently remove sync from the live app.
for (const key of ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY"]) {
  if (!process.env[key]) {
    console.error(
      `${key} is not set. See docs/sync.md, step 3: a deploy needs it so sign-in stays in the app.`,
    );
    process.exit(1);
  }
}

run("pnpm", ["build"]);

// The service worker and manifest must revalidate on every visit so a new build reaches installed phones.
const noCache = { "cache-control": "public, max-age=0, must-revalidate" };
rmSync(".vercel/output", { recursive: true, force: true });
mkdirSync(".vercel/output", { recursive: true });
cpSync("dist", ".vercel/output/static", { recursive: true });
writeFileSync(
  ".vercel/output/config.json",
  JSON.stringify({
    version: 3,
    // Deletes the accounts whose 7 days are up. Hobby plans allow a daily run at most.
    crons: [{ path: "/api/delete-accounts", schedule: "0 3 * * *" }],
    routes: [
      {
        src: "/(sw\\.js|registerSW\\.js|manifest\\.webmanifest|index\\.html)",
        headers: noCache,
        continue: true,
      },
      // MCP clients look for this document at the site root, with or without the endpoint path.
      {
        src: "/\\.well-known/oauth-protected-resource(?:/.*)?",
        dest: "/api/oauth-protected-resource",
      },
      { handle: "filesystem" },
      { src: "/(.*)", dest: "/index.html" },
    ],
  }),
);
run("node", ["scripts/build-api.mjs"]);
// Vercel needs a linked project to accept a prebuilt upload; link creates "focus" on first run.
mkdirSync(".vercel", { recursive: true });
run("pnpm", [
  "dlx",
  VERCEL,
  "link",
  "--yes",
  "--project",
  PROJECT,
  "--token",
  process.env.VERCEL_TOKEN,
]);
const { projectId, orgId } = JSON.parse(readFileSync(".vercel/project.json", "utf8"));
const api = async (method, path, body) => {
  const res = await fetch(
    `https://api.vercel.com${path}${path.includes("?") ? "&" : "?"}teamId=${orgId}`,
    {
      method,
      headers: {
        authorization: `Bearer ${process.env.VERCEL_TOKEN}`,
        "content-type": "application/json",
      },
      body: body && JSON.stringify(body),
    },
  );
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return res.json();
};

// The API functions (sync and MCP) read these at run time. Values come from the environment of this command
// (kept in Infinitary secrets), are stored encrypted by Vercel and are never printed.
for (const key of [
  "DATABASE_URL",
  "SUPABASE_URL",
  "SUPABASE_JWT_SECRET",
  "SUPABASE_SERVICE_ROLE_KEY",
  "CRON_SECRET",
  "FOCUS_SITE_URL",
]) {
  const value = process.env[key];
  if (!value) continue;
  await api("POST", `/v10/projects/${projectId}/env?upsert=true`, {
    key,
    value,
    type: "encrypted",
    target: ["production"],
  });
  console.log(`Set ${key} on the Vercel project`);
}

const url = run(
  "pnpm",
  ["dlx", VERCEL, "deploy", "--prebuilt", "--prod", "--yes", "--token", process.env.VERCEL_TOKEN],
  true,
).trim();
// New Vercel projects put deployments behind Vercel sign-in, which blocks a phone install.
// The sync API checks a Supabase sign-in on every request, so the project is made public and its
// stable production address (not the per-deploy one) is printed.
await api("PATCH", `/v9/projects/${projectId}`, { ssoProtection: null });
const project = await api("GET", `/v9/projects/${projectId}`);
const aliases = project.targets?.production?.alias ?? [];
const site = aliases.length ? `https://${aliases.sort((a, b) => a.length - b.length)[0]}` : url;
writeFileSync(".vercel/last-url.txt", `${site}\n`);
console.log(`\nDeployed: ${site}`);
