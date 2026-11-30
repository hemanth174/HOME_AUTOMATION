import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminServer';
import { getMqttControlClient, getMqttControlConfigError } from '@/lib/mqttControlServer';

export const dynamic = 'force-dynamic';

function ownerForAdminEmail(email) {
  const normalized = (email || '').trim().toLowerCase();
  if (normalized === 'ramasaiahemanth@gmail.com') return 'hemanth';
  if (normalized === 'lrvkausthubh@gmail.com') return 'lrv';
  return null;
}

function explainSchemaError(error, fallback) {
  const message = error?.message || fallback;
  if (/mqtt_server_schedules|mqtt_schedule_action|mqtt_server_requests|column .*action|column .*approved_by|column .*approved_at/i.test(message)) {
    return 'The MQTT Supabase migration is only partially applied. Run the complete current supabase/mqtt_server_control.sql file in the MQTT discovery project, then refresh this page.';
  }
  return message;
}

export async function GET(request) {
  const auth = await requireAdmin(request, { permission: 'mqtt' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const mqtt = getMqttControlClient();
  if (!mqtt) return NextResponse.json({ error: getMqttControlConfigError() }, { status: 503 });
  const { data, error } = await mqtt.from('mqtt_server_schedules').select('id,action,owner_name,scheduled_at,status,created_by,approved_by,approved_at,created_at,completed_at').order('scheduled_at', { ascending: false }).limit(15);
  if (error) return NextResponse.json({ error: explainSchemaError(error, 'Could not load MQTT schedules.'), code: 'MQTT_SCHEMA_MIGRATION_REQUIRED' }, { status: 503 });
  return NextResponse.json({ schedules: data || [] }, { headers: { 'Cache-Control': 'no-store, private' } });
}

export async function POST(request) {
  const auth = await requireAdmin(request, { permission: 'mqtt' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const mqtt = getMqttControlClient();
  if (!mqtt) return NextResponse.json({ error: getMqttControlConfigError() }, { status: 503 });
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 }); }
  if (!['start', 'stop'].includes(body.action) || !body.scheduledAt || !Number.isFinite(Date.parse(body.scheduledAt)) || (body.action === 'start' && !['lrv', 'hemanth'].includes(body.owner))) {
    return NextResponse.json({ error: 'Choose start or stop, and a valid date and time. A laptop is required for a scheduled start.' }, { status: 400 });
  }
  const { data, error } = await mqtt.rpc('mqtt_schedule_action', { p_action: body.action, p_owner: body.action === 'start' ? body.owner : null, p_scheduled_at: new Date(body.scheduledAt).toISOString(), p_created_by: auth.user.email || null, p_created_by_owner: ownerForAdminEmail(auth.user.email) });
  if (error) return NextResponse.json({ error: explainSchemaError(error, 'Could not schedule the MQTT action.'), code: 'MQTT_SCHEMA_MIGRATION_REQUIRED' }, { status: 503 });
  const message = data?.status === 'pending_approval'
    ? `One-time MQTT ${body.action} request created. The target server owner must approve it.`
    : `One-time MQTT ${body.action} scheduled. No second-admin approval is required for your own server.`;
  return NextResponse.json({ schedule: data, message }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(request) {
  const auth = await requireAdmin(request, { permission: 'mqtt' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const mqtt = getMqttControlClient();
  if (!mqtt) return NextResponse.json({ error: getMqttControlConfigError() }, { status: 503 });
  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 }); }
  if (!body.id) return NextResponse.json({ error: 'A schedule ID is required.' }, { status: 400 });
  const { data, error } = await mqtt.rpc('mqtt_cancel_schedule', { p_schedule_id: body.id });
  if (error) return NextResponse.json({ error: explainSchemaError(error, 'Could not cancel the scheduled MQTT action.'), code: 'MQTT_SCHEMA_MIGRATION_REQUIRED' }, { status: 503 });
  if (data?.ok !== true) return NextResponse.json({ error: 'This schedule has already started or finished.' }, { status: 409 });
  return NextResponse.json({ ok: true, message: 'Scheduled start cancelled.' });
}
