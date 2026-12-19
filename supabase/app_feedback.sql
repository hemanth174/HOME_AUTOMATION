-- Run in the VikaTech application Supabase project, not the MQTT project.
-- Feedback is written and reviewed only through authenticated server routes.
create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  user_email text not null,
  rating smallint not null check (rating between 1 and 5),
  kind text not null check (kind in ('idea', 'issue', 'praise', 'other')),
  page_path text not null default '/' check (char_length(page_path) between 1 and 240),
  message text not null check (char_length(trim(message)) between 10 and 2000),
  status text not null default 'new' check (status in ('new', 'reviewed')),
  reviewed_at timestamptz,
  reviewed_by text,
  created_at timestamptz not null default now()
);

create index if not exists app_feedback_status_created_idx
  on public.app_feedback(status, created_at desc);
create index if not exists app_feedback_user_created_idx
  on public.app_feedback(user_id, created_at desc);

alter table public.app_feedback enable row level security;
revoke all on public.app_feedback from public, anon, authenticated;
grant all on public.app_feedback to service_role;
