-- Secure the ephemeral VikaTech meeting signaling and invite channels.
-- Apply this once in the Supabase SQL Editor before enabling calls.

-- Meeting metadata powers the short /meeting/{id} URL, schedule, and history.
-- Chat and file messages do not use this table; they stay in live peer sessions.
CREATE TABLE IF NOT EXISTS public.vikatech_meetings (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9_-]{8,16}$'),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  host_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  host_email text NOT NULL,
  host_name text NOT NULL,
  status text NOT NULL CHECK (status IN ('scheduled', 'live', 'ended', 'cancelled')),
  scheduled_at timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  attendee_emails text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS vikatech_meetings_schedule_idx
  ON public.vikatech_meetings (scheduled_at ASC)
  WHERE status = 'scheduled';
CREATE INDEX IF NOT EXISTS vikatech_meetings_history_idx
  ON public.vikatech_meetings (created_at DESC);

ALTER TABLE public.vikatech_meetings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vikatech_meetings FROM anon, authenticated;
GRANT ALL ON public.vikatech_meetings TO service_role;

CREATE OR REPLACE FUNCTION public.can_use_vikatech_meetings()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    lower(coalesce(auth.jwt() ->> 'email', '')) IN (
      'lrvkausthubh@gmail.com',
      'ramasaiahemanth@gmail.com'
    )
    OR EXISTS (
      SELECT 1
      FROM public.admin_staff AS staff
      WHERE lower(staff.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        AND staff.role = 'sub_admin'
        AND staff.active IS TRUE
        AND coalesce((staff.permissions ->> 'meetings')::boolean, TRUE)
    );
$$;

REVOKE ALL ON FUNCTION public.can_use_vikatech_meetings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_use_vikatech_meetings() TO authenticated;

DROP POLICY IF EXISTS "VikaTech meeting admins can receive signaling" ON realtime.messages;
CREATE POLICY "VikaTech meeting admins can receive signaling"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  realtime.messages.extension IN ('broadcast', 'presence')
  AND realtime.topic() LIKE 'vikatech-meeting-%'
  AND public.can_use_vikatech_meetings()
);

DROP POLICY IF EXISTS "VikaTech meeting admins can send signaling" ON realtime.messages;
CREATE POLICY "VikaTech meeting admins can send signaling"
ON realtime.messages
FOR INSERT
TO authenticated
WITH CHECK (
  realtime.messages.extension IN ('broadcast', 'presence')
  AND realtime.topic() LIKE 'vikatech-meeting-%'
  AND public.can_use_vikatech_meetings()
);
