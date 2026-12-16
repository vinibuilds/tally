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

## One-time setup (needs the owner's accounts)

1. Create a Supabase project. Run `supabase/migrations/0001_focus_sync.sql` in its SQL editor.
2. Supabase, Authentication, Providers: enable Google and GitHub with OAuth apps whose callback is
   `https://<project>.supabase.co/auth/v1/callback`. Add the Focus site URL under URL Configuration.
3. Build and deploy with these in the environment (keep them in Infinitary secrets):
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public, baked into the build) and, for the function,
   `SUPABASE_URL`, `DATABASE_URL` (the pooled Postgres address), `FOCUS_ALLOWED_EMAILS` and, for a
   project that still uses the shared JWT secret, `SUPABASE_JWT_SECRET`.
   `pnpm deploy:vercel` bundles `api/sync.ts`, uploads the function variables and deploys.

## Tests

No Docker means no local Supabase, so tests run the real migration on PGlite (Postgres in WASM) with
a small shim for `auth.users`, `auth.uid()` and the `authenticated` role (`tests/support/standin.ts`).
Not covered by the stand-in: Supabase's own sign-in service and the Google or GitHub round trip.
