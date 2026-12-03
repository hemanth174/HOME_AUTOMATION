-- VikaTech per-device login registry.
-- Run once in the VikaTech Supabase project SQL editor.

create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null,
  device_name text not null default 'Web device',
  platform text not null default 'Web',
  user_agent text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  logged_out_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  unique (user_id, device_id)
);

alter table public.user_devices enable row level security;

drop policy if exists "Users can read their own device sessions" on public.user_devices;
create policy "Users can read their own device sessions"
  on public.user_devices
  for select
  to authenticated
  using (auth.uid() = user_id);

create index if not exists user_devices_user_last_seen_idx
  on public.user_devices (user_id, last_seen_at desc);

notify pgrst, 'reload schema';
