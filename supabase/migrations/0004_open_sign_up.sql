-- Open sign-up: anyone may make an account, so each person's use is bounded.
-- One row per sync request in the last two minutes; the API refuses a 61st in a minute. A row is the
-- person's own (row-level security), like every other table here.
create table if not exists focus.sync_hits (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists sync_hits_user_at on focus.sync_hits (user_id, at);

alter table focus.sync_hits enable row level security;
drop policy if exists sync_hits_own on focus.sync_hits;
create policy sync_hits_own on focus.sync_hits
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
grant select, insert, delete on focus.sync_hits to authenticated;
