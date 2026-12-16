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

## Pictures

A task can hold pictures. The device shrinks each to 1600 px on the long side as WebP, keeps the Blob in the
`pictures` IndexedDB table, and queues a small `picture` record (task, bytes, `removedAt`) that syncs like a completion:
a set, with removal as a tombstone. Signed in, the image goes to the private Supabase Storage bucket `pictures` at
`<user id>/<picture id>.webp` after its record has synced; other devices download it when the task page opens and keep a
copy (an offline device shows "Picture on another device" until then). A removed picture's object is deleted a minute
after removal, so the Undo toast can still bring it back.

`supabase/migrations/0002_pictures.sql` creates the bucket (private, 5 MB an object) and the `storage.objects` policies:
select, insert and delete only where the first folder is `auth.uid()`, and an insert is refused past 25 MB in the
folder. The app also checks both limits before storing a picture and says so in plain words. The bucket's policies are
the only thing between one account and another's pictures; there is no update policy.

**Export my data** includes each task's notes and its pictures (as data URLs; a picture this device has no copy of is
listed without one).

## Security

- `supabase/migrations/0001_focus_sync.sql` turns on row-level security: a user sees and writes only rows
  whose `user_id` is their own `auth.uid()`. The function runs each request as the `authenticated`
  role with the caller's claims, so the policy applies even if a query forgot its filter.
- The function verifies the Supabase JWT (HS256 with `SUPABASE_JWT_SECRET`, otherwise the project's
  JWKS). `FOCUS_ALLOWED_EMAILS` (comma separated) restricts it to the owner. Also turn off
  "Allow new users to sign up" in Supabase once the owner has signed in.

## Live setup (crew work, after merge)

The crew does this; the owner only signs in to Supabase, GitHub and Google and consents to use them.

1. Create the Supabase project and run every file in `supabase/migrations/` in order (Management API and SQL). Apply each new migration to the live project before deploying code that needs it: `0003` is required by the Claude connector, and its tool calls fail without it.
   The table lives in the `focus` schema, which the public Data API does not expose.
2. Enable the Google and GitHub providers with OAuth apps whose callback is
   `https://<project>.supabase.co/auth/v1/callback` (made in the task browser after a sign-in handoff),
   set the Site URL and redirect list under URL Configuration (see "The address" below), and switch sign-ups off once the owner is in.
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

## The address

Tally lives at `https://tallymarks.vercel.app` (`SITE_URL` in `src/lib/site.ts`). It was `https://focus-eta-one.vercel.app`;
both names belong to the same Vercel project and the same build. A browser's stored data does not cross addresses, so
the build shows a small "Tally moved" page on the old host (`OLD_HOSTS`, `src/components/MovedPage.tsx`) instead of the app:

- a device with no tasks goes straight to the new address;
- a device with tasks and no account is offered Sign in, so its list uploads (the normal first sign-in queues everything),
  and a link to go without signing in (that list then stays on the old address);
- a signed-in device leaves once nothing waits to upload, and says so with Try again if the upload fails.

After the move, sign in again at the new address: the session does not cross either. Address checklist, in this order:

1. Supabase, URL Configuration: set the Site URL to `https://tallymarks.vercel.app` and add `https://tallymarks.vercel.app/**` to the
   redirect list (the consent page follows the Site URL). **Add** the bare origin `https://focus-eta-one.vercel.app` too: the
   moved page signs in with `redirectTo: window.location.origin`, Supabase accepts only the Site URL's own host without an entry,
   and a `/**` entry does not match a bare origin. Without it that sign-in lands on the new address without its PKCE verifier
   and the list stays on the old one.
2. Deploy. `FOCUS_SITE_URL` stays unset (remove it if set): it pins the MCP resource to one address, so the old host's
   `/api/mcp` would advertise the new one and MCP clients registered at the old address would refuse it. Both hosts serve the
   same function, so no Claude connector needs re-adding.
3. `FOCUS_URL` in `extension/newtab.js`. The Google and GitHub OAuth apps keep the Supabase project's own callback, so they do not change.

Do the move when no Claude consent sign-in is in flight: it would land on the moved page and lose its authorization id.

## Tests

No Docker means no local Supabase, so tests run the real migration on PGlite (Postgres in WASM) with
a small shim for `auth.users`, `auth.uid()` and the `anon` and `authenticated` roles (`tests/support/standin.ts`).
Not covered by the stand-in: Supabase's own sign-in service and the Google or GitHub round trip.
