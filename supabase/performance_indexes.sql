-- Optional indexes for the queries the website and notification job run most.
-- Run query 5 in security_audit_checks.sql first and skip any that already exist
-- under another name. On a large table, run each statement on its own as
-- "create index concurrently ..." so writes are not blocked.
create index if not exists activity_logs_user_created_idx
  on public.activity_logs (user_id, created_at desc) where deleted_at is null;
create index if not exists activity_logs_device_created_idx
  on public.activity_logs (device_id, created_at);
create index if not exists devices_user_relay_idx
  on public.devices (user_id, relay_index) where deleted_at is null;
create index if not exists devices_board_idx on public.devices (board_id);
create index if not exists boards_user_idx on public.boards (user_id) where deleted_at is null;
create index if not exists alarms_fired_trigger_idx
  on public.alarms (trigger_at) where fired and deleted_at is null;
create index if not exists user_notifications_user_type_created_idx
  on public.user_notifications (user_id, type, created_at desc);
