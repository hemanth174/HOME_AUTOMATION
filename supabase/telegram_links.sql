-- Lets each VikaTech user connect their own Telegram chat.
-- Run once in the VikaTech application's Supabase SQL editor. Safe to run again.
-- Only the server (service role) can read or change these tables.

create table if not exists public.telegram_links (
  id uuid primary key default gen_random_uuid(),
  chat_id bigint not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  telegram_name text,
  created_at timestamptz not null default now()
);
create index if not exists telegram_links_user_idx on public.telegram_links (user_id);

-- One waiting code per account. Only a hash is stored, never the code itself.
create table if not exists public.telegram_link_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null
);

create table if not exists public.telegram_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  used integer not null default 0,
  primary key (user_id, day)
);

alter table public.telegram_links enable row level security;
alter table public.telegram_link_codes enable row level security;
alter table public.telegram_ai_usage enable row level security;
revoke all on public.telegram_links, public.telegram_link_codes, public.telegram_ai_usage from anon, authenticated;
grant select, insert, update, delete on public.telegram_links, public.telegram_link_codes, public.telegram_ai_usage to service_role;

-- Uses up the code and links the chat in one step, so a code can work only once.
create or replace function public.telegram_connect(p_code_hash text, p_chat_id bigint, p_name text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare v_user uuid;
begin
  delete from public.telegram_link_codes
    where code_hash = p_code_hash and expires_at > now() returning user_id into v_user;
  if v_user is null then return null; end if;
  if (select count(*) from public.telegram_links where user_id = v_user and chat_id <> p_chat_id) >= 5 then
    raise exception 'TELEGRAM_CHAT_LIMIT';
  end if;
  insert into public.telegram_links (chat_id, user_id, telegram_name) values (p_chat_id, v_user, left(p_name, 80))
    on conflict (chat_id) do update
      set user_id = excluded.user_id, telegram_name = excluded.telegram_name, created_at = now();
  return v_user;
end; $$;

-- Counts one AI message. Returns false when today's limit is already used.
create or replace function public.telegram_use_ai(p_user uuid, p_limit integer)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_used integer; v_day date := (now() at time zone 'Asia/Kolkata')::date;
begin
  insert into public.telegram_ai_usage (user_id, day, used) values (p_user, v_day, 1)
    on conflict (user_id, day) do update set used = telegram_ai_usage.used + 1
      where telegram_ai_usage.used < p_limit
    returning used into v_used;
  delete from public.telegram_ai_usage where user_id = p_user and day < v_day - 30;
  return v_used is not null and v_used <= p_limit;
end; $$;

revoke all on function public.telegram_connect(text, bigint, text) from public, anon, authenticated;
revoke all on function public.telegram_use_ai(uuid, integer) from public, anon, authenticated;
grant execute on function public.telegram_connect(text, bigint, text) to service_role;
grant execute on function public.telegram_use_ai(uuid, integer) to service_role;

notify pgrst, 'reload schema';
