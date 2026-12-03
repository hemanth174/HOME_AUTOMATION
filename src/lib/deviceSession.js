import { supabase } from '@/lib/supabase';

let runtimeFallbackId = '';

function fallbackDeviceId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function sessionIdFromToken(token) {
  try {
    const segment = String(token || '').split('.')[1];
    if (!segment) return '';
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded));
    return String(payload.session_id || payload.sid || '').trim();
  } catch {
    return '';
  }
}

export function getDeviceId(sessionOrToken = null) {
  const token = typeof sessionOrToken === 'string' ? sessionOrToken : sessionOrToken?.access_token;
  const sessionId = sessionIdFromToken(token);
  if (sessionId) return sessionId;
  if (!runtimeFallbackId) runtimeFallbackId = fallbackDeviceId();
  return runtimeFallbackId;
}

function detectBrowser(userAgent) {
  if (/Edg\//i.test(userAgent)) return 'Edge';
  if (/Chrome\//i.test(userAgent)) return 'Chrome';
  if (/Firefox\//i.test(userAgent)) return 'Firefox';
  if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) return 'Safari';
  return 'Browser';
}

function detectPlatform(userAgent) {
  if (/Windows/i.test(userAgent)) return 'Windows';
  if (/Android/i.test(userAgent)) return 'Android';
  if (/(iPhone|iPad|iPod)/i.test(userAgent)) return 'iOS';
  if (/Mac OS X/i.test(userAgent)) return 'macOS';
  if (/Linux/i.test(userAgent)) return 'Linux';
  return 'Web';
}

export function getDeviceIdentity(session = null) {
  if (typeof window === 'undefined') {
    return { deviceId: '', deviceName: 'Unknown device', platform: 'Unknown device', userAgent: '' };
  }
  const userAgent = navigator.userAgent || '';
  const platformHint = navigator.userAgentData?.platform || navigator.platform || '';
  const isDesktop = Boolean(window.vikatechDesktop?.desktop);
  const platform = detectPlatform(`${userAgent} ${platformHint}`);
  const deviceName = isDesktop
    ? `VikaTech Desktop · ${platform}`
    : `${detectBrowser(userAgent)} · ${platform}`;
  return {
    deviceId: getDeviceId(session),
    deviceName,
    platform,
    userAgent: userAgent.slice(0, 500),
  };
}

async function authenticatedRequest(method, body = null) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return { response: null, payload: null };

  const identity = getDeviceIdentity(session);
  const response = await fetch('/api/device', {
    method,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'Content-Type': 'application/json',
      'X-Device-ID': identity.deviceId,
    },
    body: body ? JSON.stringify({ ...body, deviceId: body.deviceId || identity.deviceId }) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  return { response, payload, identity };
}

export function registerCurrentDevice() {
  return authenticatedRequest('POST');
}

export function markDeviceLoggedOut() {
  return authenticatedRequest('PATCH', { action: 'logout' });
}
