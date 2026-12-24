-- Read-only checks. Run each query in the VikaTech application project's SQL
-- Editor. Nothing here changes data. The base table definitions and policies are
-- not stored in this repository, so these answers can only come from the live project.

-- 1. Tables without row-level security. Expected: no rows.
select c.relname as table_without_rls
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
order by 1;

-- 2. Every policy. Check order_trackings first: the public tracking page reads it.
-- A policy for anon with a condition of "true" exposes every customer's name,
-- phone number and address, not only the order that was searched for.
select tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies where schemaname = 'public'
order by (tablename = 'order_trackings') desc, tablename, cmd;

-- 3. Privileged functions that visitors or customers can call.
-- Check verify_security_answers, get_security_questions, create_security_profile
-- and summarize_and_prune_old_logs.
select p.proname, pg_get_function_identity_arguments(p.oid) as arguments,
  has_function_privilege('anon', p.oid, 'execute') as visitors_can_run,
  has_function_privilege('authenticated', p.oid, 'execute') as customers_can_run
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
order by 3 desc, 1;

-- 4. Tables that send live updates. The dashboard needs boards, devices and
-- presets; alarms, schedules and activity_logs are used by their pages.
select tablename from pg_publication_tables
where pubname = 'supabase_realtime' and schemaname = 'public' order by 1;

-- 5. Existing indexes on the busiest tables. Compare with performance_indexes.sql.
select tablename, indexname, indexdef from pg_indexes
where schemaname = 'public'
  and tablename in ('activity_logs','alarms','boards','devices','schedules','user_notifications','daily_analytics')
order by 1, 2;

-- 6. Largest tables.
select relname, n_live_tup as rows, pg_size_pretty(pg_total_relation_size(relid)) as total_size
from pg_stat_user_tables where schemaname = 'public'
order by pg_total_relation_size(relid) desc limit 15;

-- 7. Slowest work overall. Needs the pg_stat_statements extension.
select calls, round(total_exec_time)::bigint as total_ms, round(mean_exec_time::numeric, 2) as mean_ms, left(query, 160) as query
from extensions.pg_stat_statements order by total_exec_time desc limit 20;
