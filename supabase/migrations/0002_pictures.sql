-- Pictures on tasks. The record (task, size, removal) syncs like any other; the image itself lives in a
-- private Storage bucket, one folder per person: <user id>/<picture id>.webp.
alter table focus.records drop constraint if exists records_kind_check;
alter table focus.records
  add constraint records_kind_check check (kind in ('task', 'completion', 'settings', 'picture'));

-- 5 MB a picture (the bucket refuses more); never public.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pictures', 'pictures', false, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- A person reads, adds and deletes only inside the folder named by their own id. No update policy:
-- a picture is written once and removed, never replaced.
drop policy if exists pictures_select_own on storage.objects;
create policy pictures_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- What the signed-in person's folder holds. A policy on storage.objects cannot read storage.objects itself
-- (Postgres reports infinite recursion), so the sum runs in a function that skips row-level security. It
-- answers only for the caller's own folder.
create or replace function focus.picture_bytes_used() returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)
    from storage.objects o
   where o.bucket_id = 'pictures'
     and (storage.foldername(o.name))[1] = (select auth.uid())::text
$$;
revoke all on function focus.picture_bytes_used() from public;
grant execute on function focus.picture_bytes_used() to authenticated;

-- Adds are also capped at 25 MB a person, counted over what the folder already holds.
drop policy if exists pictures_insert_own on storage.objects;
create policy pictures_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'pictures'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and coalesce((metadata ->> 'size')::bigint, 0) + focus.picture_bytes_used() <= 26214400
  );

drop policy if exists pictures_delete_own on storage.objects;
create policy pictures_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'pictures' and (storage.foldername(name))[1] = (select auth.uid())::text);
