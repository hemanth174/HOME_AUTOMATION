import { createClient } from '@supabase/supabase-js';

function getMqttSupabaseUrl() {
  return (
    process.env.MQTT_SUPABASE_URL ||
    process.env.ESP32_DISCOVERY_SUPABASE_URL ||
    process.env.SUPABASE_MONITORING_MQTT_URL ||
    process.env.SUPABASE_MONITORING_MQTT_REF ||
    process.env.NEXT_PUBLIC_MQTT_SUPABASE_URL ||
    ''
  ).trim();
}

function getMqttSupabaseKey() {
  return (
    process.env.MQTT_SUPABASE_SERVICE_ROLE_KEY ||
    process.env.MQTT_SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_MONITORING_MQTT_SECRET_KEY ||
    ''
  ).trim();
}

export function getMqttControlClient() {
  const url = getMqttSupabaseUrl();
  const key = getMqttSupabaseKey();
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

export function getMqttControlConfigError() {
  if (!getMqttSupabaseUrl()) return 'MQTT Supabase URL is not configured. Set MQTT_SUPABASE_URL or ESP32_DISCOVERY_SUPABASE_URL, then restart the VikaTech server.';
  if (!getMqttSupabaseKey()) return 'MQTT Supabase service-role key is not configured. Set MQTT_SUPABASE_SERVICE_ROLE_KEY, then restart the VikaTech server.';
  return null;
}
