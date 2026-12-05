import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminServer';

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
  return NextResponse.json({ meeting: data }, { headers: { 'Cache-Control': 'no-store' } });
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
  return NextResponse.json({ meeting: data }, { headers: { 'Cache-Control': 'no-store' } });
}
