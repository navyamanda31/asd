-- supabase/storage.sql
-- Creates the `listings` storage bucket and the policies that govern it.
--
-- Convention: objects are uploaded under the path
--     <owner_uuid>/<timestamp>-<random>.<ext>
-- The folder-name-prefix trick is what the delete policy uses to verify
-- the caller owns the file.
--
-- Bucket is public for reads (so <img src={image_url}> works without auth).
-- Uploads require a valid user, deletes require the uploader.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'listings',
  'listings',
  true,
  4194304,                    -- 4 MB
  array['image/png','image/jpeg','image/webp','image/gif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "listings-storage: public read"     on storage.objects;
drop policy if exists "listings-storage: authed upload"   on storage.objects;
drop policy if exists "listings-storage: owner delete"    on storage.objects;

create policy "listings-storage: public read"
  on storage.objects for select
  using (bucket_id = 'listings');

create policy "listings-storage: authed upload"
  on storage.objects for insert
  with check (
    bucket_id = 'listings'
    and auth.role() = 'authenticated'
    -- Enforce the <owner_uuid>/... path so one user can't upload into
    -- another user's folder. storage.foldername(name)[1] returns the
    -- first path segment as text.
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "listings-storage: owner delete"
  on storage.objects for delete
  using (
    bucket_id = 'listings'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
