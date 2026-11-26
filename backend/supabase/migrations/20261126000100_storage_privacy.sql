-- Photo storage privacy from the 26 Nov 2026 audit. Run once in the Supabase SQL editor after
-- 20261027000100_storage.sql. Safe to run again.
--
-- Before: anyone could LIST every file in the place-photos bucket, including photos still waiting
-- for review or rejected, and see every uploader's user id (each user's folder is named after it).
-- Now: listing is limited to a user's own folder and to admins. Approved photos keep working
-- exactly as before, because the app and admin site show them through their public links, which
-- do not depend on this rule.

drop policy if exists "place photos are public" on storage.objects;
drop policy if exists "owners and admins list place photos" on storage.objects;

create policy "owners and admins list place photos"
  on storage.objects for select
  using (
    bucket_id = 'place-photos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );
