import { NextResponse } from 'next/server';
import { authenticateUser } from '@/lib/adminServer';
import { canManageSessions, sessionIdFromRequest, sessionNeedsWrite } from '@/lib/deviceSessionServer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DEVICE_SELECT = 'id,device_id,device_name,platform,user_agent,status,created_at,updated_at,last_seen_at,logged_out_at,approved_at,revoked_at';

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function getDeviceId(request, payload = {}) {
  // Trust the session ID inside the verified token. The value sent by the page
  // is only a fallback, because a caller could copy another device's ID.
  return sessionIdFromRequest(request) || cleanText(payload.deviceId || request.headers.get('x-device-id'), 128);
}

function isMissingDeviceTable(error) {
  const message = `${error?.code || ''} ${error?.message || ''}`;
  return /user_devices|schema cache|PGRST205|42P01/i.test(message);
}

function configurationError() {
  return NextResponse.json(
    {
      error: 'Device sessions are not configured yet. Run supabase/user_device_sessions.sql in the project SQL editor.',
      code: 'DEVICE_SESSIONS_NOT_CONFIGURED',
    },
    { status: 503, headers: { 'Cache-Control': 'no-store' } },
  );
}

function serverError(error) {
  if (isMissingDeviceTable(error)) return configurationError();
  return NextResponse.json({ error: error?.message || 'Could not update device sessions.' }, { status: 500 });
}

async function findDevice(admin, userId, deviceId) {
  const { data, error } = await admin
    .from('user_devices')
    .select(DEVICE_SELECT)
    .eq('user_id', userId)
    .eq('device_id', deviceId)
    .maybeSingle();
  return { data, error };
}

async function findActiveApprovedDevices(admin, userId) {
  const activeSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  return admin
    .from('user_devices')
    .select('id,user_agent,platform')
    .eq('user_id', userId)
    .eq('status', 'approved')
    .is('logged_out_at', null)
    .gte('last_seen_at', activeSince);
}

function canTrustSameClient(activeDevices, userAgent) {
  if (!activeDevices?.length) return true;
  return Boolean(userAgent) && activeDevices.every((device) => device.user_agent && device.user_agent === userAgent);
}

export async function GET(request) {
  const auth = await authenticateUser(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await auth.admin
    .from('user_devices')
    .select(DEVICE_SELECT)
    .eq('user_id', auth.user.id)
    .order('last_seen_at', { ascending: false });
  if (error) return serverError(error);

  return NextResponse.json(
    { devices: data || [], currentDeviceId: getDeviceId(request) },
    { headers: { 'Cache-Control': 'no-store, private' } },
  );
}

export async function POST(request) {
  const auth = await authenticateUser(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const payload = await request.json().catch(() => ({}));
  const deviceId = getDeviceId(request, payload);
  const platform = cleanText(payload.platform, 60) || 'Web';
  const deviceName = cleanText(payload.deviceName, 120) || `${platform} device`;
  const userAgent = cleanText(payload.userAgent, 500);
  if (!deviceId) return NextResponse.json({ error: 'A device identifier is required.' }, { status: 400 });

  const existingResult = await findDevice(auth.admin, auth.user.id, deviceId);
  if (existingResult.error) return serverError(existingResult.error);
  const existing = existingResult.data;

  if (existing?.status === 'revoked') {
    return NextResponse.json(
      { status: 'revoked', device: existing, error: 'This device has been revoked. Approve it again from another signed-in device.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (existing?.status === 'pending') {
    const { data: activeDevices, error: activeError } = await findActiveApprovedDevices(auth.admin, auth.user.id);
    if (activeError) return serverError(activeError);
    if (canTrustSameClient(activeDevices, userAgent)) {
      const now = new Date().toISOString();
      const { data, error } = await auth.admin
        .from('user_devices')
        .update({ status: 'approved', approved_at: now, approved_by: auth.user.id, last_seen_at: now, logged_out_at: null, updated_at: now })
        .eq('id', existing.id)
        .eq('user_id', auth.user.id)
        .select(DEVICE_SELECT)
        .single();
      if (error) return serverError(error);
      return NextResponse.json({ status: 'approved', device: data, requiresApproval: false }, { headers: { 'Cache-Control': 'no-store' } });
    }
  }

  if (!existing) {
    const { data: activeDevices, error: activeError } = await findActiveApprovedDevices(auth.admin, auth.user.id);
    if (activeError) return serverError(activeError);

    const status = canTrustSameClient(activeDevices, userAgent) ? 'approved' : 'pending';
    const now = new Date().toISOString();
    const { data, error } = await auth.admin
      .from('user_devices')
      .insert({
        user_id: auth.user.id,
        device_id: deviceId,
        device_name: deviceName,
        platform,
        user_agent: userAgent || null,
        status,
        last_seen_at: now,
        logged_out_at: null,
        approved_at: status === 'approved' ? now : null,
        approved_by: status === 'approved' ? auth.user.id : null,
      })
      .select(DEVICE_SELECT)
      .single();
    if (error) return serverError(error);
    return NextResponse.json(
      { status, device: data, requiresApproval: status === 'pending' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (!sessionNeedsWrite(existing, { deviceName, platform, userAgent })) {
    return NextResponse.json(
      { status: existing.status, device: existing, requiresApproval: existing.status === 'pending' },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const now = new Date().toISOString();
  const { data, error } = await auth.admin
    .from('user_devices')
    .update({
      device_name: deviceName,
      platform,
      user_agent: userAgent || existing.user_agent,
      last_seen_at: now,
      logged_out_at: null,
      updated_at: now,
    })
    .eq('id', existing.id)
    .eq('user_id', auth.user.id)
    .select(DEVICE_SELECT)
    .single();
  if (error) return serverError(error);
  return NextResponse.json(
    { status: data.status, device: data, requiresApproval: data.status === 'pending' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function PATCH(request) {
  const auth = await authenticateUser(request);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const payload = await request.json().catch(() => ({}));
  const action = cleanText(payload.action, 20).toLowerCase();
  const deviceId = getDeviceId(request, payload);
  const rowId = cleanText(payload.id, 80);

  if (!['approve', 'revoke', 'logout'].includes(action)) {
    return NextResponse.json({ error: 'Choose approve, revoke, or logout.' }, { status: 400 });
  }
  if (action === 'logout' && !deviceId) {
    return NextResponse.json({ error: 'The current device could not be identified.' }, { status: 400 });
  }
  if (action !== 'logout' && !rowId) {
    return NextResponse.json({ error: 'A device record is required.' }, { status: 400 });
  }

  if (action !== 'logout') {
    // Without this check a waiting or revoked device could approve itself.
    const { data: caller, error: callerError } = await findDevice(auth.admin, auth.user.id, deviceId);
    if (callerError) return serverError(callerError);
    if (!canManageSessions(caller)) {
      return NextResponse.json({ error: 'Use an approved device to manage signed-in devices.' }, { status: 403 });
    }
  }

  let query = auth.admin.from('user_devices').select(DEVICE_SELECT).eq('user_id', auth.user.id);
  query = action === 'logout' ? query.eq('device_id', deviceId) : query.eq('id', rowId);
  const { data: device, error: lookupError } = await query.maybeSingle();
  if (lookupError) return serverError(lookupError);
  if (!device) return NextResponse.json({ error: 'Device not found.' }, { status: 404 });

  const now = new Date().toISOString();
  const update = action === 'approve'
    ? { status: 'approved', approved_at: now, approved_by: auth.user.id, revoked_at: null, logged_out_at: null, updated_at: now }
    : action === 'revoke'
      ? { status: 'revoked', revoked_at: now, logged_out_at: now, updated_at: now }
      : { logged_out_at: now, updated_at: now };

  const { data, error } = await auth.admin
    .from('user_devices')
    .update(update)
    .eq('id', device.id)
    .eq('user_id', auth.user.id)
    .select(DEVICE_SELECT)
    .single();
  if (error) return serverError(error);
  return NextResponse.json({ ok: true, status: data.status, device: data }, { headers: { 'Cache-Control': 'no-store' } });
}
