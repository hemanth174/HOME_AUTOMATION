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

function explainSchemaError(error) {
  const message = error?.message || 'Could not read MQTT control state.';
  if (/schema cache|mqtt_server_requests|mqtt_server_schedules|mqtt_schedule_action/i.test(message)) {
    return 'The MQTT database objects exist, but Supabase API schema cache is stale. Run NOTIFY pgrst, \'reload schema\'; in the MQTT discovery project, wait a few seconds, then refresh.';
  }
  return message;
}

export async function GET(request) {
  const auth = await requireAdmin(request, { permission: 'mqtt' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const configurationError = getMqttControlConfigError();
  const mqtt = getMqttControlClient();
  if (!mqtt) return NextResponse.json({ error: configurationError, configured: false }, { status: 503, headers: { 'Cache-Control': 'no-store' } });

  const [{ data: state, error: stateError }, { data: discovery, error: discoveryError }, { data: requests, error: requestsError }] = await Promise.all([
    mqtt.from('mqtt_server_control').select('is_mqtt_on,owner_name,owner_device,runtime_details,heartbeat_at,lease_until,desired_run,requested_owner,server_started_at,updated_at').eq('id', true).maybeSingle(),
    mqtt.from('app_discovery').select('backend_url,updated_at').eq('id', true).maybeSingle(),
    mqtt.from('mqtt_server_requests').select('id,action,owner_name,requested_by,schedule_id,scheduled_at,status,created_at').eq('status', 'pending_approval').order('created_at', { ascending: false }).limit(20),
  ]);
  if (stateError || discoveryError || requestsError) {
    const error = stateError || discoveryError || requestsError;
    return NextResponse.json({ error: explainSchemaError(error), code: 'MQTT_SCHEMA_UNAVAILABLE', configured: true }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json({ configured: true, state: state || null, backendUrl: discovery?.backend_url || null, requests: requests || [] }, { headers: { 'Cache-Control': 'no-store, private' } });
}

export async function POST(request) {
  const auth = await requireAdmin(request, { permission: 'mqtt' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const mqtt = getMqttControlClient();
  if (!mqtt) return NextResponse.json({ error: getMqttControlConfigError() }, { status: 503 });
  let payload;
  try { payload = await request.json(); } catch { return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 }); }

  let data;
  let error;
  if (payload.action === 'start' && ['lrv', 'hemanth'].includes(payload.owner)) {
    ({ data, error } = await mqtt.rpc('mqtt_request_start', { p_owner: payload.owner, p_requested_by: auth.user.email, p_requester_owner: ownerForAdminEmail(auth.user.email) }));
  } else if (payload.action === 'stop') {
    ({ data, error } = await mqtt.rpc('mqtt_request_stop', { p_requested_by: auth.user.email, p_requester_owner: ownerForAdminEmail(auth.user.email) }));
  } else if (payload.action === 'approve' && payload.requestId) {
    ({ data, error } = await mqtt.rpc('mqtt_approve_request', { p_request_id: payload.requestId, p_approver: auth.user.email, p_approver_owner: ownerForAdminEmail(auth.user.email) }));
  } else if (payload.action === 'reject' && payload.requestId) {
    ({ data, error } = await mqtt.rpc('mqtt_reject_request', { p_request_id: payload.requestId, p_approver: auth.user.email, p_approver_owner: ownerForAdminEmail(auth.user.email), p_note: payload.note || null }));
  } else {
    return NextResponse.json({ error: 'Choose a laptop, server action, or approval request.' }, { status: 400 });
  }
  if (error) return NextResponse.json({ error: explainSchemaError(error), code: 'MQTT_SCHEMA_UNAVAILABLE' }, { status: 503 });
  if (data?.ok === false) {
    const message = data.reason === 'already_running'
      ? `MQTT is already owned by ${data.owner_name}.`
      : data.reason === 'request_pending'
      ? 'Another MQTT request is already waiting for approval.'
      : data.reason === 'already_stopped'
      ? 'The MQTT server is already stopped.'
      : data.reason === 'self_approval'
      ? 'A request must be approved by the other admin.'
      : data.reason === 'request_not_pending'
      ? 'This request is no longer waiting for approval.'
      : data.reason === 'target_owner_approval_required'
      ? 'Only the target laptop owner can approve this request.'
      : 'The MQTT request could not be accepted.';
    return NextResponse.json({ ...data, error: message }, { status: 409 });
  }
  return NextResponse.json({ ...data, message: data?.message || (payload.action === 'start' ? `Start requested on ${payload.owner}. Waiting for the other admin's approval.` : payload.action === 'stop' ? "Stop requested. Waiting for the other admin's approval." : 'Approval updated.') }, { headers: { 'Cache-Control': 'no-store' } });
}
