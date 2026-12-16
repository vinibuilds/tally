# Sign-in and sync

Focus stays fully usable offline. Signing in (Google or GitHub, through Supabase Auth) adds a copy in
Supabase Postgres so a phone and a computer show the same data.

## How a change travels

1. Every local write (`src/lib/repo.ts`) saves the row and, in the same IndexedDB transaction, queues
   the changed fields in the `outbox` table with a timestamp.
2. When online and signed in, `syncOnce` (`src/lib/sync.ts`) posts up to 500 queued changes and its
   cursor to `/api/sync`, and gets back every record that changed on the server since that cursor.
3. The server (`src/server/handler.ts`) merges each field by time. A field written later wins; ties
   break on the value, so every replica picks the same winner in any order. Fields of one record that
   different devices edited both survive. Per-day overrides and per-category areas are separate fields.
4. Completions are created once with a unique id (a set); only `undoneAt` changes later.
5. A delete is a tombstone: `deletedAt` is just another field. Nothing is removed from either side.
6. Pulled values never overwrite a field that still has a newer queued local write.

On first sign-in on a device, everything stored there is queued once. Seed data has fixed ids, so a
second device's seed merges instead of duplicating.

The status line reads **Synced** when nothing waits, and **Saved on this phone, will sync** while
offline or while changes are queued. A failed attempt says so in plain words with **Try again**.
**Export my data** (Settings) downloads everything on the device as JSON, signed in or not.

## Security

- `supabase/migrations/0001_focus_sync.sql` turns on row-level security: a user sees and writes only rows
  whose `user_id` is their own `auth.uid()`. The function runs each request as the `authenticated`
  role with the caller's claims, so the policy applies even if a query forgot its filter.
- The function verifies the Supabase JWT (HS256 with `SUPABASE_JWT_SECRET`, otherwise the project's
  JWKS). `FOCUS_ALLOWED_EMAILS` (comma separated) restricts it to the owner. Also turn off
  "Allow new users to sign up" in Supabase once the owner has signed in.

## Live setup (crew work, after merge)

The crew does this; the owner only signs in to Supabase, GitHub and Google and consents to use them.

1. Create the Supabase project and run `supabase/migrations/0001_focus_sync.sql` (Management API and SQL).
   The table lives in the `focus` schema, which the public Data API does not expose.
2. Enable the Google and GitHub providers with OAuth apps whose callback is
   `https://<project>.supabase.co/auth/v1/callback` (made in the task browser after a sign-in handoff),
   add the Focus site URL under URL Configuration, and switch sign-ups off once the owner is in.
3. Deploy with these in the environment, kept in Infinitary secrets and never printed:
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public, baked into the build; the deploy stops without them),
   and for the function `SUPABASE_URL`, `DATABASE_URL` (the pooled Postgres address, with no `sslmode` or `sslrootcert` parameter: they would replace the pinned CA),
   `FOCUS_ALLOWED_EMAILS` (the function refuses every account while it is empty) and, for a project that
   still uses the shared JWT secret, `SUPABASE_JWT_SECRET`. `pnpm deploy:vercel` bundles the functions in `api/` (sync, and the MCP server described in `docs/mcp.md`),
   uploads the function variables and deploys.
4. Live proof: sign in on the deployed site, and again from the installed home-screen app on the phone,
   where an OAuth redirect out of a standalone web app is the likeliest thing to break.

The database connection verifies Supabase's root certificate (`src/server/supabase-ca.ts`); if a project
uses a newer CA, replace it there.

## Tests

No Docker means no local Supabase, so tests run the real migration on PGlite (Postgres in WASM) with
a small shim for `auth.users`, `auth.uid()` and the `anon` and `authenticated` roles (`tests/support/standin.ts`).
Not covered by the stand-in: Supabase's own sign-in service and the Google or GitHub round trip.
