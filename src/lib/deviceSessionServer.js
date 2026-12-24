// Call these only after the access token has been verified with Supabase Auth.

export function sessionIdFromRequest(request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || '';
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8'));
    return typeof payload.session_id === 'string' ? payload.session_id.slice(0, 128) : '';
  } catch {
    return '';
  }
}

export const LAST_SEEN_WRITE_MS = 10 * 60 * 1000;

// Skip the database write when nothing about this session has changed.
export function sessionNeedsWrite(existing, next, now = Date.now()) {
  if (existing.logged_out_at) return true;
  if (existing.device_name !== next.deviceName || existing.platform !== next.platform) return true;
  if (next.userAgent && existing.user_agent !== next.userAgent) return true;
  const age = now - new Date(existing.last_seen_at || 0).getTime();
  return !(age >= 0 && age < LAST_SEEN_WRITE_MS);
}

export function canManageSessions(callerSession) {
  return callerSession?.status === 'approved' && !callerSession.logged_out_at;
}
