# Focus

A personal, offline-first PWA that shows what to do today and what to do first. Mobile first,
minimalist. Data lives on the device in IndexedDB (Dexie) and syncs to Supabase once signed in.

## Stack

Vite + React 19 + TypeScript, Tailwind 4, Radix (Dialog, Toast), Dexie, vite-plugin-pwa
(precaching service worker), Biome, Vitest, Playwright, pnpm 12 (pinned by `packageManager`; pnpm 9
cannot read the lockfile). Node 22 LTS.

## Gate (all must pass)

```
pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm e2e
```

`pnpm e2e` builds and serves `dist` on port 4173; it needs `pnpm exec playwright install chromium`
once. `pnpm format` applies Biome fixes. `pnpm icons` regenerates the PNG icons.

## Deploy

Hosted as a static site on Vercel (Hobby plan) at https://focus-eta-one.vercel.app. `VERCEL_TOKEN=... VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... pnpm deploy:vercel` (the deploy stops without the two VITE values; add `DATABASE_URL`, `SUPABASE_URL`, `FOCUS_ALLOWED_EMAILS`, `FOCUS_TIMEZONE` (an IANA zone such as Europe/Berlin; the MCP server's day starts in it and falls back to UTC), optional `SUPABASE_JWT_SECRET` and `FOCUS_SITE_URL` when they change, see `docs/sync.md` and `docs/mcp.md`) builds `dist`, packages
it as a Vercel prebuilt output (`scripts/deploy.mjs`) and prints the production URL. The token lives in
Infinitary secrets, never in the repo. `pnpm check:live <url>` proves a deployment in headless Chromium:
it loads, the manifest is installable, the service worker controls the page and the app renders offline.
Sync: see `docs/sync.md`; nothing leaves the device until the owner signs in.

## Layout

- `src/server`, `api/`, `supabase/`: the sync API and the MCP server (Vercel functions) and the Postgres schema.
- `src/lib`: pure domain logic and storage. `day.ts` (4 AM day boundary), `recurrence.ts`,
  `order.ts` (temporary order), `seed.ts`, `repo.ts` (writes), `db.ts`, `strings.ts`.
- `extension/`: the new-tab browser extension (see README). `scripts/`: deploy, icons, packing.
- `src/components`: UI. `tests/`: Vitest. `e2e/`: Playwright. `docs/design.md`: design decisions.

## Rules

- **Copy language: English** (default setting `en`; `pt-BR` exists). Every user-visible string
  lives in `src/lib/strings.ts`; both languages keep the same keys. No literals in components.
- **Day boundary:** a day starts at the `dayStart` setting (04:00), never at midnight. Always get
  today's key from `dayKey()`, and use day keys (`YYYY-MM-DD`), not timestamps, for scheduling.
- **Completions are an append-only log.** Unticking sets `undoneAt`; nothing is deleted. Tasks are
  soft-deleted with `deletedAt`. This keeps later sync a set merge.
- **Design rules (Krug, Nielsen):** self-explaining labels, one main action per screen, standard
  patterns, 44 px tap targets, visible status, undo everywhere (toast, no confirm dialogs), "just
  today or every time" when editing a recurring task, one accent colour, plain-word errors with
  retry. Desktop shortcuts: `n` add, space ticks the "Do this first" task.
- Tailwind note: do not add unlayered CSS that sets `color` on elements; it overrides utilities.
- Tests need a stated intent; comments record decisions only.
