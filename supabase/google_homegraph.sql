-- Google HomeGraph event delivery for VikaTech.
--
-- Prerequisites:
--   1. Deploy supabase/functions/google-home-events with --no-verify-jwt.
--   2. Store the same random webhook secret in Supabase Vault under the name
--      google_homegraph_webhook_secret, and as the Edge Function secret
--      GOOGLE_HOMEGRAPH_WEBHOOK_SECRET.
--   3. Set GOOGLE_HOMEGRAPH_SERVICE_ACCOUNT_JSON and
--      SUPABASE_SERVICE_ROLE_KEY on the Edge Function.
--   4. Set GOOGLE_HOMEGRAPH_ENABLED=true on the smarthome function only after
--      the events function, credentials, and these triggers are working.
--
-- This migration adds Google Home tracking tables but does not change existing
-- relay columns or the current MQTT dispatch behavior.

create extension if not exists pg_net with schema extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- Track whether Google Home has linked each VikaTech user. This prevents
-- device triggers from sending HomeGraph events after an account is unlinked.
create table if not exists public.google_home_linked_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.google_home_linked_accounts enable row level security;
revoke all on table public.google_home_linked_accounts from public, anon, authenticated;
grant select, insert, update, delete on table public.google_home_linked_accounts to service_role;

-- Cache board connectivity transitions so stale/offline changes can be
-- reported even when a board stops sending heartbeats.
create table if not exists public.google_home_board_presence (
  board_id uuid primary key references public.boards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  is_online boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.google_home_board_presence enable row level security;
revoke all on table public.google_home_board_presence from public, anon, authenticated, service_role;

create or replace function public.dispatch_google_homegraph_event(
  p_action text,
  p_user_id uuid,
  p_device_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, extensions, vault
as $$
declare
  v_secret text;
  v_timestamp text;
  v_body text;
  v_signature text;
begin
  if p_action not in ('request_sync', 'report_state') or p_user_id is null or p_device_id is null then
    return;
  end if;

  if not exists (
    select 1 from public.google_home_linked_accounts
    where user_id = p_user_id
  ) then
    return;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'google_homegraph_webhook_secret'
  limit 1;

  if v_secret is null or v_secret = '' then
    raise warning 'Google HomeGraph Vault secret is missing; skipping % event', p_action;
    return;
  end if;

  v_timestamp := floor(extract(epoch from clock_timestamp()))::bigint::text;
  v_body := jsonb_build_object(
    'eventId', gen_random_uuid(),
    'action', p_action,
    'userId', p_user_id,
    'deviceId', p_device_id
  )::text;
  v_signature := encode(
    extensions.hmac(
      convert_to(v_timestamp || '.' || v_body, 'UTF8'),
      convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );

  perform net.http_post(
    url := 'https://ojuvphlkzbxwjhqzexbt.supabase.co/functions/v1/google-home-events',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-vika-timestamp', v_timestamp,
      'x-vika-signature', v_signature
    ),
    body := v_body::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;

create or replace function public.track_google_home_board_presence()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_online boolean;
  v_device_id uuid;
begin
  v_online := new.deleted_at is null
    and new.last_seen is not null
    and new.last_seen >= v_now - interval '75 seconds'
    and new.last_seen <= v_now + interval '10 seconds';

  insert into public.google_home_board_presence as stored (
    board_id, user_id, is_online, updated_at
  ) values (
    new.id, new.user_id, v_online, v_now
  )
  on conflict (board_id) do update
    set user_id = excluded.user_id,
        is_online = excluded.is_online,
        updated_at = excluded.updated_at
    where stored.user_id is distinct from excluded.user_id
       or stored.is_online is distinct from excluded.is_online;

  if tg_op = 'UPDATE'
    and (old.deleted_at is distinct from new.deleted_at or old.user_id is distinct from new.user_id) then
    for v_device_id in
      select id from public.devices where board_id = new.id
    loop
      perform public.dispatch_google_homegraph_event('request_sync', old.user_id, v_device_id);
      if old.user_id is distinct from new.user_id then
        perform public.dispatch_google_homegraph_event('request_sync', new.user_id, v_device_id);
      end if;
    end loop;
  end if;

  return new;
end;
$$;

create or replace function public.report_google_home_presence_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_device_id uuid;
begin
  if tg_op = 'UPDATE' then
    if old.is_online is not distinct from new.is_online then
      return new;
    end if;
  end if;

  for v_device_id in
    select id from public.devices
    where board_id = new.board_id
      and user_id = new.user_id
      and deleted_at is null
  loop
    perform public.dispatch_google_homegraph_event('report_state', new.user_id, v_device_id);
  end loop;

  return new;
end;
$$;

create or replace function public.mark_stale_google_home_boards_offline()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_updated integer;
begin
  update public.google_home_board_presence as presence
    set is_online = false,
        updated_at = clock_timestamp()
  from public.boards as board
  where board.id = presence.board_id
    and presence.is_online
    and (
      board.deleted_at is not null
      or board.last_seen is null
      or board.last_seen < clock_timestamp() - interval '75 seconds'
    );

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

-- Seed state for existing boards before installing the transition triggers.
insert into public.google_home_board_presence (board_id, user_id, is_online, updated_at)
select
  board.id,
  board.user_id,
  board.deleted_at is null
    and board.last_seen is not null
    and board.last_seen >= clock_timestamp() - interval '75 seconds'
    and board.last_seen <= clock_timestamp() + interval '10 seconds',
  clock_timestamp()
from public.boards as board
on conflict (board_id) do update
  set user_id = excluded.user_id,
      is_online = excluded.is_online,
      updated_at = excluded.updated_at;

drop trigger if exists google_home_board_presence_from_boards on public.boards;
create trigger google_home_board_presence_from_boards
after insert or update on public.boards
for each row execute function public.track_google_home_board_presence();

drop trigger if exists google_home_presence_after_transition on public.google_home_board_presence;
create trigger google_home_presence_after_transition
after insert or update on public.google_home_board_presence
for each row execute function public.report_google_home_presence_transition();

create or replace function public.google_home_devices_after_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.dispatch_google_homegraph_event('request_sync', new.user_id, new.id);
    return new;
  elsif tg_op = 'DELETE' then
    perform public.dispatch_google_homegraph_event('request_sync', old.user_id, old.id);
    return old;
  end if;

  if old.user_id is distinct from new.user_id
    or old.name is distinct from new.name
    or old.board_id is distinct from new.board_id
    or old.deleted_at is distinct from new.deleted_at then
    perform public.dispatch_google_homegraph_event('request_sync', old.user_id, old.id);
    if new.user_id is distinct from old.user_id then
      perform public.dispatch_google_homegraph_event('request_sync', new.user_id, new.id);
    end if;
  end if;

  if old.is_on is distinct from new.is_on then
    perform public.dispatch_google_homegraph_event('report_state', new.user_id, new.id);
  end if;

  return new;
end;
$$;

drop trigger if exists google_home_devices_after_change on public.devices;
create trigger google_home_devices_after_change
after insert or update or delete on public.devices
for each row execute function public.google_home_devices_after_change();

revoke all on function public.dispatch_google_homegraph_event(text, uuid, uuid) from public, anon, authenticated;
revoke all on function public.track_google_home_board_presence() from public, anon, authenticated;
revoke all on function public.report_google_home_presence_transition() from public, anon, authenticated;
revoke all on function public.mark_stale_google_home_boards_offline() from public, anon, authenticated;
revoke all on function public.google_home_devices_after_change() from public, anon, authenticated;

-- Mark boards offline after their heartbeat has been stale for 75 seconds.
do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid from cron.job where jobname = 'vikatech-google-home-presence'
  loop
    perform cron.unschedule(v_job_id);
  end loop;
  perform cron.schedule(
    'vikatech-google-home-presence',
    '* * * * *',
    'select public.mark_stale_google_home_boards_offline();'
  );
end;
$$;

comment on function public.dispatch_google_homegraph_event(text, uuid, uuid) is
  'Signed internal HomeGraph Request Sync and Report State delivery for VikaTech devices.';
