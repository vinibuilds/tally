# Claude connector (MCP)

Tally runs a remote MCP server (Streamable HTTP) at `/api/mcp` on the same Vercel site as the app. It lets
Claude Code, claude.ai connectors and other MCP clients work with the owner's tasks. It touches Tally data only.

## Sign-in: OAuth 2.1 through Supabase Auth

Supabase Auth is the authorization server; the function only checks the token it issues.

1. A client calls `/api/mcp` without a token and gets `401` with a `WWW-Authenticate` header that points at
   `/.well-known/oauth-protected-resource`.
2. That document (`api/oauth-protected-resource.ts`) names `<SUPABASE_URL>/auth/v1` as the authorization server.
3. The client registers itself with Supabase (dynamic client registration) and sends the owner to Supabase,
   which redirects to **`/oauth/consent`** in the Focus app (`src/components/ConsentPage.tsx`). The owner signs in
   with Google or GitHub if needed and presses **Allow**.
4. The client sends the access token. `src/server/mcp.ts` verifies it with the same rules as the sync API (signature,
   issuer, `FOCUS_ALLOWED_EMAILS`): `401` for a missing, bad or expired token, `403` for a valid sign-in whose address
   is not allowed. Every query then runs as that user, so row-level security applies as it does for sync.

## One-time Supabase setup (crew work, after merge)

In the Supabase dashboard, under **Authentication, OAuth Server**: enable the OAuth 2.1 server, enable dynamic client
registration, and set the **authorization path** to `/oauth/consent` with the site URL as the Focus address. Add
`https://<site>/**` to the redirect allow list so the consent page can send the owner through sign-in and back.

Deploy variables: those in [sync.md](sync.md), plus `FOCUS_TIMEZONE` (an IANA name such as `Europe/Berlin`; the day
starts at 4:00 in this zone, and it defaults to `UTC`) and, only behind a proxy that hides the host, `FOCUS_SITE_URL` (the public address, with no trailing
slash). Vercel passes the host on its own, and setting it pins the resource to that one address.

## Tools

| Tool                                  | Changes                                                                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------- |
| `list_today(area?)`                   | Nothing. Today's list in Focus order with each reason, and what is done.                 |
| `what_next()`                         | Nothing. The one task to do first (the four-step order) and the next three.              |
| `list_tasks(area?, status?, source?)` | Nothing. Up to 200 tasks; status `open` (default), `done`, `deleted` or `all`.           |
| `get_task(id)`                        | Nothing. One task, notes, recent completions, streak, up to 4 pictures as images.        |
| `add_task(...)`                       | Adds a task with source `claude`. Optional `project` names the repository.               |
| `update_task(id, ...)`                | Title, notes, effort (S/M/L), importance, deadline, project.                             |
| `complete_task(id, note?)`            | Ticks the task done for today.                                                           |
| `log_progress(id, note)`              | Saves a progress note without ticking the task.                                          |
| `write_day_note(text, day?)`          | One note of up to 140 characters for a day (default today), shown above "Do this first". |
| `get_day_note(day?)`                  | Nothing. The day's note, or null when none or the person cleared it.                     |
| `get_progress(from, to)`              | Nothing. What was done and noted per day, planned versus done, habit streaks.            |

Notes are Markdown (headings, bold, lists, links, quotes, `- [ ]` steps); the app shows steps as tickable and counts
them on the row. `get_task` reads the task's newest pictures (up to 4) from the private `pictures` bucket with the
caller's own token, so the bucket's rules decide what it can see. It needs `SUPABASE_URL`; set `SUPABASE_ANON_KEY` too
if the project's gateway asks for an `apikey` header. Without them it returns the task and no images.

Every write is stamped `source: claude` with a batch id (one per call). `add_task`, `complete_task` and
`update_task` also write a `claude` record that holds what the call did and the values it overwrote, so Today can say
"Claude added 2, ticked 1" and **Undo** can reverse the day's changes with the app's own rules: an added task is
soft-deleted, a tick gets `undoneAt`, and a changed field gets its old value back as a new write (a field the person
edited since is left alone). Progress notes are stamped but not part of Undo. Every tool call also refreshes one
`claude` record (`last-use`) that Settings shows as "Claude last used it". The day note and these records sync as
their own record kinds (`note`, `claude`, migration `0003`).

`what_next` and `list_today` return the exact reason line Today shows (reason, then effort, in the person's
language), from `reasonLine` in `src/lib/reason.ts`.

Writes use the sync merge: each field takes the later write, so a change from Claude and one from the phone both
survive when they touch different fields. A progress note is stored as an already-undone completion marked `log`, so
no screen counts it as a tick.

## Tests

`tests/mcp.test.ts` runs the real handler on an HTTP server over PGlite and calls every tool through the MCP SDK
client, including calls with no token, a bad one, an expired one and an address off the allow list.
`e2e/consent.spec.ts` drives the consent page with Supabase's endpoints stood in. Not covered locally: Supabase's own
OAuth server and a real Claude client; check those once after deploy by adding the connector and calling `what_next`.
