-- Run once in the VikaTech application Supabase project before deploying
-- feature-announcement reads or running scripts/announce-feature.mjs.
create table if not exists public.feature_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 160),
  message text not null check (char_length(trim(message)) between 1 and 10000),
  action_url text,
  created_at timestamptz not null default now()
);

create index if not exists feature_announcements_created_at_idx
  on public.feature_announcements (created_at desc);

alter table public.feature_announcements enable row level security;

revoke all on public.feature_announcements from public, anon, authenticated;
grant select on public.feature_announcements to authenticated;
grant all on public.feature_announcements to service_role;

drop policy if exists "Authenticated users can read feature announcements"
  on public.feature_announcements;
create policy "Authenticated users can read feature announcements"
  on public.feature_announcements
  for select
  to authenticated
  using (auth.uid() is not null);

do $$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'feature_announcements'
  ) then
    execute 'alter publication supabase_realtime add table public.feature_announcements';
  end if;
end;
$$;
