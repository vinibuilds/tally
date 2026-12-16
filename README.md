# Focus

A personal, offline-first PWA that shows what to do today and what to do first. Data lives on the
device (IndexedDB). Sign in with Google or GitHub to sync it across devices; see
[docs/sync.md](docs/sync.md). Claude can read and update the tasks through an MCP connector; see
[docs/mcp.md](docs/mcp.md).

## Develop

Node 22 LTS and pnpm 12, the version `packageManager` in `package.json` pins. pnpm 9 cannot read
`pnpm-lock.yaml` and fails with `ERR_PNPM_BROKEN_LOCKFILE`.

```
pnpm install
pnpm dev
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e
```

## Deploy

The site is a static build plus one sync function, hosted on Vercel's free Hobby plan.
Live: https://tallymarks.vercel.app

```
VERCEL_TOKEN=<token> VITE_SUPABASE_URL=<url> VITE_SUPABASE_ANON_KEY=<key> pnpm deploy:vercel
```

Create the token at https://vercel.com/account/tokens. The first run creates the `focus` project
(override with `VERCEL_PROJECT`); each run also makes the project public, since a phone cannot install behind Vercel sign-in. Later runs redeploy it. The command prints the production URL.
Never commit the token.

Check a deployment in headless Chromium (loads, installable manifest, service worker, works offline):

```
pnpm check:live https://your-site.vercel.app
```

## Connect Claude (MCP)

Claude Code and claude.ai can list today's tasks, ask what to do next, add tasks and tick them done.
The server is `https://<your-site>/api/mcp`; it asks you to sign in and approve once.

```
claude mcp add --transport http focus https://<your-site>/api/mcp
```

Then run `/mcp` inside Claude Code, pick **focus** and choose **Authenticate**. In claude.ai, open
**Settings, Connectors, Add custom connector**, give it the same address and approve. The one-time
Supabase setup and the tool list are in [docs/mcp.md](docs/mcp.md).

## Install on your phone

1. **iPhone (Safari):** open the site, tap Share, then **Add to Home Screen**.
2. **Android (Chrome):** open the site, tap the menu, then **Install app**.

It works offline after the first visit.

## New tab extension

A tiny Manifest V3 extension in `extension/` makes every new tab open the live Focus Today tab, so
it shares the site's data (and, later, sign-in). It asks for no permissions: only the new-tab
override. The page redirects to the site, whose service worker serves the cached app. Publishing to
a web store is not planned; you load it unpacked.

```
pnpm pack:extension   # writes focus-newtab-extension.zip
```

**Chrome, Edge, Brave:**

1. Unzip `focus-newtab-extension.zip` into a folder you will keep (or use the `extension/` folder).
2. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
3. Turn on **Developer mode**, click **Load unpacked** and pick the folder.
4. Open a new tab. If the browser asks whether to keep the change, choose **Keep it**.

**Firefox (same files, not tested here):** open `about:debugging#/runtime/this-firefox`, click
**Load Temporary Add-on** and pick `extension/manifest.json`. Temporary add-ons vanish when
Firefox quits; a permanent install needs a signed build.

The extension opens https://tallymarks.vercel.app. To point it at another address, change `FOCUS_URL` in `extension/newtab.js`. `pnpm e2e` loads the
extension in headless Chromium and checks that a new tab shows Today.
