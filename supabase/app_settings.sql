-- Shared application settings used by the Voice Plans and Software Plans
-- admin pages. Run this once in the Supabase SQL Editor.

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default timezone('utc', now()),
  constraint app_settings_value_object check (jsonb_typeof(value) = 'object')
);

alter table public.app_settings enable row level security;

-- The public landing page only needs to read the two pricing catalogs.
drop policy if exists app_settings_public_catalog_read on public.app_settings;
create policy app_settings_public_catalog_read
  on public.app_settings
  for select
  to anon, authenticated
  using (key in ('voice_subscription', 'software_subscription'));

-- Writes are performed by the server-side admin client after requireAdmin().
grant select on public.app_settings to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger
  on public.app_settings from anon, authenticated;
grant all on public.app_settings to service_role;

insert into public.app_settings (key, value)
values
  ('voice_subscription', '{}'::jsonb),
  ('software_subscription', '{}'::jsonb)
on conflict (key) do nothing;
