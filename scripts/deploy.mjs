// One-command deploy: build, package dist as a Vercel prebuilt output, upload, print the URL.
// Needs VERCEL_TOKEN in the environment; nothing is written to the repo except the gitignored .vercel folder.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";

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
    routes: [
      {
        src: "/(sw\\.js|registerSW\\.js|manifest\\.webmanifest|index\\.html)",
        headers: noCache,
        continue: true,
      },
      { handle: "filesystem" },
      { src: "/(.*)", dest: "/index.html" },
    ],
  }),
);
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
const url = run(
  "pnpm",
  ["dlx", VERCEL, "deploy", "--prebuilt", "--prod", "--yes", "--token", process.env.VERCEL_TOKEN],
  true,
).trim();
console.log(`\nDeployed: ${url}`);
