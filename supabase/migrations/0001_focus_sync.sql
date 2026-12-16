-- Focus sync: one row per task, completion or settings record, merged field by field.
-- `data` holds the flattened record, `clock` the time each field was last written (ms since epoch).
create sequence if not exists focus_seq;

create table if not exists focus_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('task', 'completion', 'settings')),
  id text not null,
  data jsonb not null default '{}'::jsonb,
  clock jsonb not null default '{}'::jsonb,
  -- Rises on every write; devices pull "everything after the last seq I saw".
  seq bigint not null default nextval('focus_seq'),
  primary key (user_id, kind, id)
);

create index if not exists focus_records_user_seq on focus_records (user_id, seq);

alter table focus_records enable row level security;

drop policy if exists focus_records_own on focus_records;
create policy focus_records_own on focus_records
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on focus_records from anon;
grant select, insert, update on focus_records to authenticated;
grant usage on sequence focus_seq to authenticated;
