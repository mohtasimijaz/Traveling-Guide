-- Public bucket for place photos. Uploads are limited to signed-in users, into a folder named
-- after their user id, as JPEG/PNG/WebP up to 2 MB (the app resizes to ~200 KB first).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('place-photos', 'place-photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "place photos are public"
  on storage.objects for select
  using (bucket_id = 'place-photos');

create policy "users upload into their own folder"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'place-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "admins delete photos"
  on storage.objects for delete
  using (bucket_id = 'place-photos' and public.is_admin());
