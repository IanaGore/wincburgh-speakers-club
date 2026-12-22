-- Private Supabase Storage bucket for authenticated Member Video Guides

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'portal-guides',
  'portal-guides',
  false,
  52428800,
  array['video/mp4', 'text/vtt', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "authenticated read portal guide objects" on storage.objects;
create policy "authenticated read portal guide objects"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'portal-guides');

drop policy if exists "admins manage portal guide objects" on storage.objects;
create policy "admins manage portal guide objects"
  on storage.objects for all
  to authenticated
  using (bucket_id = 'portal-guides' and coalesce(public.is_admin(), false))
  with check (bucket_id = 'portal-guides' and coalesce(public.is_admin(), false));
