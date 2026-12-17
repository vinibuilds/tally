-- Focus sync: one row per task, completion or settings record, merged field by field.
-- `data` holds the flattened record, `clock` the time each field was last written (ms since epoch).
-- A schema of its own: Supabase's public Data API only exposes `public`, so a signed-up stranger
-- cannot reach these rows with the public anon key. Only the sync function (which verifies
-- the caller's sign-in) talks to this table.
create schema if not exists focus;
grant usage on schema focus to authenticated;

create sequence if not exists focus.seq;

create table if not exists focus.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('task', 'completion', 'settings')),
  id text not null,
  data jsonb not null default '{}'::jsonb,
  clock jsonb not null default '{}'::jsonb,
  -- Rises on every write; devices pull "everything after the last seq I saw".
  seq bigint not null default nextval('focus.seq'),
  primary key (user_id, kind, id)
);

create index if not exists records_user_seq on focus.records (user_id, seq);

alter table focus.records enable row level security;

drop policy if exists records_own on focus.records;
create policy records_own on focus.records
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update on focus.records to authenticated;
grant usage on sequence focus.seq to authenticated;
