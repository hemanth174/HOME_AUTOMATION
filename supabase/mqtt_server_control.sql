-- Apply this in the MQTT discovery Supabase project (the project that owns
-- public.app_discovery), not the VikaTech application project.
-- Laptop controllers and the authenticated Admin API call these functions
-- with the MQTT project's server-only key. Never expose that key in the browser.

create table if not exists public.mqtt_server_control (
  id boolean primary key default true check (id),
  is_mqtt_on boolean not null default false,
  owner_name text check (owner_name in ('lrv', 'hemanth')),
  owner_instance text,
  owner_device text,
  runtime_details jsonb not null default '{}'::jsonb,
  heartbeat_at timestamptz,
  lease_until timestamptz,
  desired_run boolean not null default true,
  requested_owner text check (requested_owner in ('lrv', 'hemanth')),
  server_started_at timestamptz,
  updated_at timestamptz not null default now(),
  check ((owner_name is null) = (owner_instance is null)),
  check ((owner_name is null) = (lease_until is null))
);

insert into public.mqtt_server_control (id) values (true)
on conflict (id) do nothing;
alter table public.mqtt_server_control alter column desired_run set default false;
update public.mqtt_server_control
  set desired_run = false, requested_owner = null, updated_at = now()
  where is_mqtt_on = false and owner_name is null and requested_owner is null;

create table if not exists public.mqtt_server_requests (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('start', 'stop')),
  owner_name text check (owner_name in ('lrv', 'hemanth')),
  requested_by text not null,
  schedule_id uuid,
  scheduled_at timestamptz,
  status text not null default 'pending_approval' check (status in ('pending_approval', 'approved', 'rejected', 'cancelled')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text,
  decision_note text
);
create index if not exists mqtt_server_requests_pending_idx
  on public.mqtt_server_requests (created_at desc) where status = 'pending_approval';
alter table public.mqtt_server_requests enable row level security;
revoke all on public.mqtt_server_requests from anon, authenticated;
grant select on public.mqtt_server_requests to service_role;

create table if not exists public.mqtt_server_schedules (
  id uuid primary key default gen_random_uuid(),
  action text not null default 'start' check (action in ('start', 'stop')),
  owner_name text check (owner_name in ('lrv', 'hemanth')),
  scheduled_at timestamptz not null,
  status text not null default 'pending_approval' check (status in ('pending_approval', 'pending', 'started', 'skipped_running', 'missed', 'cancelled', 'rejected')),
  created_by text,
  approved_by text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
alter table public.mqtt_server_schedules add column if not exists action text;
alter table public.mqtt_server_schedules add column if not exists approved_by text;
alter table public.mqtt_server_schedules add column if not exists approved_at timestamptz;
update public.mqtt_server_schedules set action = 'start' where action is null;
alter table public.mqtt_server_schedules alter column action set default 'start';
alter table public.mqtt_server_schedules alter column action set not null;
alter table public.mqtt_server_schedules alter column owner_name drop not null;
alter table public.mqtt_server_schedules drop constraint if exists mqtt_server_schedules_action_check;
alter table public.mqtt_server_schedules add constraint mqtt_server_schedules_action_check check (action in ('start', 'stop'));
alter table public.mqtt_server_schedules drop constraint if exists mqtt_server_schedules_owner_name_check;
alter table public.mqtt_server_schedules add constraint mqtt_server_schedules_owner_name_check check (owner_name in ('lrv', 'hemanth') or owner_name is null);
alter table public.mqtt_server_schedules drop constraint if exists mqtt_server_schedules_status_check;
alter table public.mqtt_server_schedules add constraint mqtt_server_schedules_status_check check (status in ('pending_approval', 'pending', 'started', 'skipped_running', 'missed', 'cancelled', 'rejected'));
create index if not exists mqtt_server_schedules_pending_idx
  on public.mqtt_server_schedules (scheduled_at) where status = 'pending';
alter table public.mqtt_server_schedules enable row level security;
revoke all on public.mqtt_server_schedules from anon, authenticated;
grant select on public.mqtt_server_schedules to service_role;

alter table public.mqtt_server_control enable row level security;
revoke all on public.mqtt_server_control from anon, authenticated;
grant select on public.mqtt_server_control to service_role;

drop function if exists public.mqtt_request_start(text);
drop function if exists public.mqtt_request_stop();

create or replace function public.mqtt_request_start(p_owner text default null, p_requested_by text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.mqtt_server_control%rowtype; existing_request public.mqtt_server_requests%rowtype; new_id uuid;
begin
  if p_owner is null or p_owner not in ('lrv', 'hemanth') or nullif(trim(p_requested_by), '') is null then
    raise exception 'Invalid MQTT laptop owner';
  end if;
  select * into r from public.mqtt_server_control where id = true for update;
  if r.owner_name is not null and r.lease_until > now() then
    return jsonb_build_object('ok', false, 'reason', 'already_running', 'owner_name', r.owner_name, 'lease_until', r.lease_until);
  end if;
  select * into existing_request from public.mqtt_server_requests
    where status = 'pending_approval' and schedule_id is null order by created_at desc limit 1;
  if found then
    return jsonb_build_object('ok', false, 'reason', 'request_pending', 'request_id', existing_request.id,
      'action', existing_request.action, 'requested_owner', existing_request.owner_name,
      'requested_by', existing_request.requested_by);
  end if;
  insert into public.mqtt_server_requests (action, owner_name, requested_by)
    values ('start', p_owner, left(trim(p_requested_by), 200)) returning id into new_id;
  return jsonb_build_object('ok', true, 'status', 'pending_approval', 'request_id', new_id,
    'requested_owner', p_owner, 'requested_by', p_requested_by,
    'message', 'Start request submitted. It is waiting for the other admin approval.');
end;
$$;

create or replace function public.mqtt_request_stop(p_requested_by text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.mqtt_server_control%rowtype; existing_request public.mqtt_server_requests%rowtype; new_id uuid;
begin
  if nullif(trim(p_requested_by), '') is null then raise exception 'An authenticated admin is required'; end if;
  select * into r from public.mqtt_server_control where id = true for update;
  if not r.desired_run and (r.owner_name is null or r.lease_until <= now()) then
    return jsonb_build_object('ok', false, 'reason', 'already_stopped');
  end if;
  select * into existing_request from public.mqtt_server_requests
    where status = 'pending_approval' and schedule_id is null order by created_at desc limit 1;
  if found then
    return jsonb_build_object('ok', false, 'reason', 'request_pending', 'request_id', existing_request.id,
      'action', existing_request.action, 'requested_owner', existing_request.owner_name,
      'requested_by', existing_request.requested_by);
  end if;
  insert into public.mqtt_server_requests (action, owner_name, requested_by)
    values ('stop', r.owner_name, left(trim(p_requested_by), 200)) returning id into new_id;
  return jsonb_build_object('ok', true, 'status', 'pending_approval', 'request_id', new_id,
    'owner_name', r.owner_name, 'requested_by', p_requested_by,
    'message', 'Stop request submitted. It is waiting for the other admin approval.');
end;
$$;

create or replace function public.mqtt_approve_request(p_request_id uuid, p_approver text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare request_row public.mqtt_server_requests%rowtype; control_row public.mqtt_server_control%rowtype;
begin
  if p_request_id is null or nullif(trim(p_approver), '') is null then raise exception 'A request and approver are required'; end if;
  select * into request_row from public.mqtt_server_requests where id = p_request_id for update;
  if not found or request_row.status <> 'pending_approval' then
    return jsonb_build_object('ok', false, 'reason', 'request_not_pending');
  end if;
  if lower(trim(request_row.requested_by)) = lower(trim(p_approver)) then
    return jsonb_build_object('ok', false, 'reason', 'self_approval');
  end if;
  if request_row.schedule_id is not null then
    update public.mqtt_server_schedules
      set status = 'pending', approved_by = left(trim(p_approver), 200), approved_at = now()
      where id = request_row.schedule_id and status = 'pending_approval';
    if not found then return jsonb_build_object('ok', false, 'reason', 'schedule_not_pending'); end if;
  else
    select * into control_row from public.mqtt_server_control where id = true for update;
    if request_row.action = 'start' then
      if control_row.owner_name is not null and control_row.lease_until > now() then
        return jsonb_build_object('ok', false, 'reason', 'already_running', 'owner_name', control_row.owner_name);
      end if;
      update public.mqtt_server_control set desired_run = true, requested_owner = request_row.owner_name, updated_at = now() where id = true;
    else
      update public.mqtt_server_control set desired_run = false, requested_owner = null, updated_at = now() where id = true;
    end if;
  end if;
  update public.mqtt_server_requests
    set status = 'approved', decided_at = now(), decided_by = left(trim(p_approver), 200)
    where id = request_row.id;
  return jsonb_build_object('ok', true, 'status', 'approved', 'request_id', request_row.id,
    'action', request_row.action, 'owner_name', request_row.owner_name, 'schedule_id', request_row.schedule_id,
    'message', case when request_row.schedule_id is null then 'Request approved. The laptop controller will apply it.' else 'Schedule approved and queued.' end);
end;
$$;

create or replace function public.mqtt_reject_request(p_request_id uuid, p_approver text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare request_row public.mqtt_server_requests%rowtype;
begin
  if p_request_id is null or nullif(trim(p_approver), '') is null then raise exception 'A request and approver are required'; end if;
  select * into request_row from public.mqtt_server_requests where id = p_request_id for update;
  if not found or request_row.status <> 'pending_approval' then return jsonb_build_object('ok', false, 'reason', 'request_not_pending'); end if;
  if lower(trim(request_row.requested_by)) = lower(trim(p_approver)) then return jsonb_build_object('ok', false, 'reason', 'self_approval'); end if;
  if request_row.schedule_id is not null then
    update public.mqtt_server_schedules set status = 'rejected', completed_at = now() where id = request_row.schedule_id and status = 'pending_approval';
  end if;
  update public.mqtt_server_requests set status = 'rejected', decided_at = now(), decided_by = left(trim(p_approver), 200), decision_note = left(nullif(trim(p_note), ''), 500) where id = request_row.id;
  return jsonb_build_object('ok', true, 'status', 'rejected', 'request_id', request_row.id, 'message', 'Request rejected.');
end;
$$;

create or replace function public.mqtt_try_claim(p_owner text, p_instance text, p_lease_seconds integer default 45, p_device_name text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.mqtt_server_control%rowtype;
begin
  if p_owner is null or p_owner not in ('lrv', 'hemanth') or length(coalesce(p_instance, '')) < 8 then
    raise exception 'Invalid MQTT controller identity';
  end if;
  select * into r from public.mqtt_server_control where id = true for update;
  if not r.desired_run then return jsonb_build_object('ok', false, 'reason', 'stopped'); end if;
  if r.requested_owner is not null and r.requested_owner <> p_owner then
    return jsonb_build_object('ok', false, 'reason', 'requested_for_other_laptop', 'requested_owner', r.requested_owner);
  end if;
  if r.owner_name is not null and r.lease_until > now()
     and (r.owner_name <> p_owner or r.owner_instance <> p_instance) then
    return jsonb_build_object('ok', false, 'reason', 'lease_held', 'owner_name', r.owner_name, 'lease_until', r.lease_until);
  end if;
  update public.mqtt_server_control
    set is_mqtt_on = true, owner_name = p_owner, owner_instance = p_instance, owner_device = p_device_name,
        runtime_details = '{}'::jsonb, requested_owner = null,
        heartbeat_at = now(), lease_until = now() + make_interval(secs => greatest(20, least(p_lease_seconds, 120))),
        updated_at = now()
    where id = true;
  return jsonb_build_object('ok', true, 'owner_name', p_owner, 'lease_until', now() + make_interval(secs => greatest(20, least(p_lease_seconds, 120))));
end;
$$;

create or replace function public.mqtt_renew_lease(p_owner text, p_instance text, p_lease_seconds integer default 45, p_runtime_details jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.mqtt_server_control%rowtype;
begin
  select * into r from public.mqtt_server_control where id = true for update;
  if p_owner is null or p_instance is null or not r.desired_run or r.owner_name is distinct from p_owner or r.owner_instance is distinct from p_instance or r.lease_until is null or r.lease_until <= now() then
    return jsonb_build_object('ok', false, 'reason', 'lease_lost_or_stop_requested');
  end if;
  update public.mqtt_server_control
    set heartbeat_at = now(), lease_until = now() + make_interval(secs => greatest(20, least(p_lease_seconds, 120))),
        runtime_details = coalesce(p_runtime_details, '{}'::jsonb), updated_at = now()
    where id = true;
  return jsonb_build_object('ok', true, 'lease_until', now() + make_interval(secs => greatest(20, least(p_lease_seconds, 120))));
end;
$$;

create or replace function public.mqtt_mark_started(p_owner text, p_instance text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.mqtt_server_control set server_started_at = now(), updated_at = now()
   where id = true and desired_run and owner_name = p_owner and owner_instance = p_instance and lease_until > now();
  return jsonb_build_object('ok', found);
end;
$$;

create or replace function public.mqtt_release_lease(p_owner text, p_instance text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.mqtt_server_control
    set is_mqtt_on = false, owner_name = null, owner_instance = null,
        heartbeat_at = null, lease_until = null, server_started_at = null, owner_device = null,
        runtime_details = '{}'::jsonb, updated_at = now()
    where id = true and owner_name = p_owner and owner_instance = p_instance;
  return jsonb_build_object('ok', found);
end;
$$;

create or replace function public.mqtt_schedule_action(p_action text, p_owner text, p_scheduled_at timestamptz, p_created_by text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare new_id uuid; request_id uuid;
begin
  if p_action is null or p_action not in ('start', 'stop') or p_scheduled_at is null or nullif(trim(p_created_by), '') is null then raise exception 'Choose an action and a valid date and time'; end if;
  if p_action = 'start' and p_owner not in ('lrv', 'hemanth') then raise exception 'Choose a laptop for the scheduled start'; end if;
  insert into public.mqtt_server_schedules (action, owner_name, scheduled_at, status, created_by)
  values (p_action, case when p_action = 'start' then p_owner else null end, p_scheduled_at, 'pending_approval', left(trim(p_created_by), 200)) returning id into new_id;
  insert into public.mqtt_server_requests (action, owner_name, requested_by, schedule_id, scheduled_at)
  values (p_action, case when p_action = 'start' then p_owner else null end, left(trim(p_created_by), 200), new_id, p_scheduled_at) returning id into request_id;
  return jsonb_build_object('ok', true, 'id', new_id, 'request_id', request_id, 'status', 'pending_approval');
end;
$$;

create or replace function public.mqtt_schedule_start(p_owner text, p_scheduled_at timestamptz, p_created_by text default null)
returns jsonb language sql security definer set search_path = public, pg_temp as $$
  select public.mqtt_schedule_action('start', p_owner, p_scheduled_at, p_created_by);
$$;

create or replace function public.mqtt_cancel_schedule(p_schedule_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare affected integer;
begin
  update public.mqtt_server_schedules set status = 'cancelled', completed_at = now()
    where id = p_schedule_id and status in ('pending_approval', 'pending');
  get diagnostics affected = row_count;
  update public.mqtt_server_requests set status = 'cancelled', decided_at = now(), decision_note = 'Schedule cancelled by an admin.'
    where schedule_id = p_schedule_id and status = 'pending_approval';
  return jsonb_build_object('ok', affected = 1);
end;
$$;

create or replace function public.mqtt_run_due_schedule(p_owner text, p_instance text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.mqtt_server_schedules%rowtype; control_row public.mqtt_server_control%rowtype;
begin
  update public.mqtt_server_schedules set status = 'missed', completed_at = now()
    where status = 'pending' and scheduled_at < now() - interval '60 seconds';
  select * into r from public.mqtt_server_schedules
   where status = 'pending' and (action = 'stop' or owner_name = p_owner) and scheduled_at <= now()
     and scheduled_at >= now() - interval '60 seconds'
   order by scheduled_at limit 1 for update skip locked;
  if not found then return jsonb_build_object('ok', false, 'reason', 'none_due'); end if;
  select * into control_row from public.mqtt_server_control where id = true for update;
  if r.action = 'start' and control_row.owner_name is not null and control_row.lease_until > now() then
    update public.mqtt_server_schedules set status = 'skipped_running', completed_at = now() where id = r.id;
    return jsonb_build_object('ok', false, 'reason', 'server_already_running', 'id', r.id);
  end if;
  if r.action = 'start' and control_row.desired_run and control_row.requested_owner is not null and control_row.requested_owner <> p_owner then
    update public.mqtt_server_schedules set status = 'skipped_running', completed_at = now() where id = r.id;
    return jsonb_build_object('ok', false, 'reason', 'another_start_requested', 'id', r.id);
  end if;
  update public.mqtt_server_schedules set status = 'started', completed_at = now() where id = r.id;
  if r.action = 'stop' then
    update public.mqtt_server_control set desired_run = false, requested_owner = null, updated_at = now() where id = true;
  else
    update public.mqtt_server_control set desired_run = true, requested_owner = p_owner, updated_at = now() where id = true;
  end if;
  return jsonb_build_object('ok', true, 'id', r.id, 'action', r.action, 'owner_name', r.owner_name);
end;
$$;

revoke all on function public.mqtt_request_start(text, text) from public, anon, authenticated;
revoke all on function public.mqtt_request_stop(text) from public, anon, authenticated;
revoke all on function public.mqtt_approve_request(uuid, text) from public, anon, authenticated;
revoke all on function public.mqtt_reject_request(uuid, text, text) from public, anon, authenticated;
revoke all on function public.mqtt_try_claim(text, text, integer, text) from public, anon, authenticated;
revoke all on function public.mqtt_renew_lease(text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.mqtt_mark_started(text, text) from public, anon, authenticated;
revoke all on function public.mqtt_release_lease(text, text) from public, anon, authenticated;
grant execute on function public.mqtt_request_start(text, text) to service_role;
grant execute on function public.mqtt_request_stop(text) to service_role;
grant execute on function public.mqtt_approve_request(uuid, text) to service_role;
grant execute on function public.mqtt_reject_request(uuid, text, text) to service_role;
grant execute on function public.mqtt_try_claim(text, text, integer, text) to service_role;
grant execute on function public.mqtt_renew_lease(text, text, integer, jsonb) to service_role;
grant execute on function public.mqtt_mark_started(text, text) to service_role;
grant execute on function public.mqtt_release_lease(text, text) to service_role;
revoke all on function public.mqtt_schedule_action(text, text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.mqtt_schedule_start(text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.mqtt_cancel_schedule(uuid) from public, anon, authenticated;
revoke all on function public.mqtt_run_due_schedule(text, text) from public, anon, authenticated;
grant execute on function public.mqtt_schedule_action(text, text, timestamptz, text) to service_role;
grant execute on function public.mqtt_schedule_start(text, timestamptz, text) to service_role;
grant execute on function public.mqtt_cancel_schedule(uuid) to service_role;
grant execute on function public.mqtt_run_due_schedule(text, text) to service_role;

-- Refresh Supabase PostgREST after creating or altering these tables.
notify pgrst, 'reload schema';
