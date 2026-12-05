-- Apply once to an existing VikaTech Supabase project before deploying the web app.
-- Adds meeting notification types and enables the meetings permission for sub-admins.
begin;

alter table public.user_notifications
  drop constraint if exists user_notifications_type_check;
alter table public.user_notifications
  add constraint user_notifications_type_check
  check (type in (
    'alarm', 'schedule', 'energy', 'ghost', 'system',
    'device_offline', 'device_online', 'meeting_call', 'meeting_started'
  ));

alter table public.admin_feature_requests
  drop constraint if exists admin_feature_requests_feature_key_check;
alter table public.admin_feature_requests
  add constraint admin_feature_requests_feature_key_check
  check (feature_key in (
    'support', 'support_create', 'support_delete', 'orders_view', 'orders_manage',
    'approvals', 'hardware', 'mqtt', 'monitoring', 'voice_plans',
    'software_plans', 'meetings'
  ));

create or replace function public.set_sub_admin_permission(
  p_email text, p_feature text, p_enabled boolean, p_actor text
) returns public.admin_staff
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_staff public.admin_staff%rowtype;
  v_permissions jsonb;
begin
  if auth.role() <> 'service_role' then raise exception 'Service role required'; end if;
  if p_feature not in (
    'support', 'support_create', 'support_delete', 'orders_view', 'orders_manage',
    'approvals', 'hardware', 'mqtt', 'monitoring', 'voice_plans',
    'software_plans', 'meetings'
  ) or p_enabled is null then raise exception 'Invalid permission change'; end if;

  select * into v_staff from public.admin_staff
  where email = lower(trim(p_email)) and role = 'sub_admin' for update;
  if not found then raise exception 'Sub admin not found'; end if;

  v_permissions := jsonb_set(coalesce(v_staff.permissions, '{}'::jsonb), array[p_feature], to_jsonb(p_enabled), true);
  if p_enabled and p_feature in ('support_create', 'support_delete') then
    v_permissions := jsonb_set(v_permissions, '{support}', 'true'::jsonb, true);
  elsif p_enabled and p_feature = 'orders_manage' then
    v_permissions := jsonb_set(v_permissions, '{orders_view}', 'true'::jsonb, true);
  elsif not p_enabled and p_feature = 'support' then
    v_permissions := v_permissions || '{"support_create":false,"support_delete":false}'::jsonb;
  elsif not p_enabled and p_feature = 'orders_view' then
    v_permissions := jsonb_set(v_permissions, '{orders_manage}', 'false'::jsonb, true);
  end if;

  update public.admin_staff set permissions = v_permissions, updated_at = now()
  where email = v_staff.email returning * into v_staff;
  insert into public.admin_staff_audit(actor_email, staff_email, action)
  values (p_actor, v_staff.email, (case when p_enabled then 'granted:' else 'revoked:' end) || p_feature);

  if p_enabled then
    update public.admin_feature_requests
    set status = 'approved', resolved_at = now(), resolved_by = p_actor
    where staff_email = v_staff.email and feature_key = p_feature and status = 'pending';
  end if;
  return v_staff;
end;
$$;

revoke all on function public.set_sub_admin_permission(text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.set_sub_admin_permission(text, text, boolean, text) to service_role;

commit;
