import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminServer';
import { createMeetingUrl } from '@/lib/adminMeetings';
import { dispatchNotification } from '@/lib/serverNotifications';

export const dynamic = 'force-dynamic';

const validId = (value) => /^[A-Za-z0-9_-]{8,80}$/.test(value || '');

export async function GET(request, { params }) {
  const auth = await requireAdmin(request, { permission: 'meetings' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { meetingId } = await params;
  if (!validId(meetingId)) return NextResponse.json({ error: 'Invalid meeting link' }, { status: 400 });

  const { data, error } = await auth.admin.from('vikatech_meetings').select('*').eq('id', meetingId).maybeSingle();
  if (error) return NextResponse.json({ error: error.message || 'Could not load this meeting' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'This meeting link is unavailable' }, { status: 404 });
  const canManage = data.host_user_id === auth.user.id || auth.role === 'main_admin';
  return NextResponse.json({ meeting: { ...data, canManage } }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function PATCH(request, { params }) {
  const auth = await requireAdmin(request, { permission: 'meetings' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { meetingId } = await params;
  if (!validId(meetingId)) return NextResponse.json({ error: 'Invalid meeting link' }, { status: 400 });

  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid meeting update' }, { status: 400 }); }
  const { data: current, error: lookupError } = await auth.admin.from('vikatech_meetings').select('*').eq('id', meetingId).maybeSingle();
  if (lookupError) return NextResponse.json({ error: lookupError.message || 'Could not load this meeting' }, { status: 500 });
  if (!current) return NextResponse.json({ error: 'This meeting link is unavailable' }, { status: 404 });

  const canManage = current.host_user_id === auth.user.id || auth.role === 'main_admin';
  const action = body?.action;
  if (!canManage) return NextResponse.json({ error: 'Only the host or a main admin can manage this meeting' }, { status: 403 });

  const now = new Date().toISOString();
  let updates;
  if (action === 'start') {
    if (!['scheduled', 'live'].includes(current.status)) return NextResponse.json({ error: 'This meeting has already ended' }, { status: 409 });
    updates = { status: 'live', started_at: current.started_at || now, ended_at: null, updated_at: now };
  } else if (action === 'end' || action === 'cancel') {
    if (current.status === 'ended' || current.status === 'cancelled') return NextResponse.json({ meeting: current });
    updates = { status: action === 'cancel' ? 'cancelled' : 'ended', ended_at: now, updated_at: now };
  } else {
    return NextResponse.json({ error: 'Unsupported meeting action' }, { status: 400 });
  }

  const { data, error } = await auth.admin.from('vikatech_meetings').update(updates).eq('id', meetingId).select('*').single();
  if (error) return NextResponse.json({ error: error.message || 'Could not update this meeting' }, { status: 500 });

  if (action === 'start' && current.status === 'scheduled') {
    try {
      const { data: authData, error: authError } = await auth.admin.auth.admin.listUsers({ perPage: 1000 });
      if (authError) throw authError;
      const userByEmail = new Map((authData?.users || []).map((person) => [person.email?.trim().toLowerCase(), person]));
      const url = createMeetingUrl(data, new URL(request.url).origin);
      const invitees = [...new Set((data.attendee_emails || []).map((email) => email?.trim().toLowerCase()).filter(Boolean))]
        .map((email) => userByEmail.get(email))
        .filter((person) => person?.id && person.id !== data.host_user_id);
      await Promise.allSettled(invitees.map((person) => dispatchNotification(auth.admin, {
        userId: person.id,
        type: 'meeting_started',
        title: `${data.title || 'VikaTech meeting'} has started`,
        body: `${data.host_name || 'The host'} started the scheduled meeting. Join now.`,
        url,
        dedupeKey: `meeting-started:${data.id}`,
        data: {
          kind: 'meeting_started',
          meeting: {
            id: data.id,
            title: data.title || 'VikaTech project meeting',
            url,
            hostUserId: data.host_user_id,
            hostName: data.host_name || 'VikaTech admin',
          },
        },
      })));
    } catch {
      // Meeting state is already live; notification delivery must not undo it.
    }
  }

  return NextResponse.json({ meeting: { ...data, canManage } }, { headers: { 'Cache-Control': 'no-store' } });
}
