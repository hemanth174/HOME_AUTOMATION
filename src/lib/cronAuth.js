import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value) => createHash('sha256').update(String(value)).digest();

// Cron routes use the service role, so a missing secret must block the call
// instead of leaving the route open.
export function isAuthorizedCron(request, secret = process.env.CRON_SECRET) {
  if (!secret) return false;
  const supplied = request.headers.get('authorization') || '';
  return timingSafeEqual(digest(supplied), digest(`Bearer ${secret}`));
}
