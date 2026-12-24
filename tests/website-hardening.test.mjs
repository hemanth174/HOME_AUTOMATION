import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isAuthorizedCron } from '../src/lib/cronAuth.js';
import { canManageSessions, LAST_SEEN_WRITE_MS, sessionIdFromRequest, sessionNeedsWrite } from '../src/lib/deviceSessionServer.js';
import { createEmailCode, EMAIL_CODE_TTL_MS, verifyEmailCode } from '../src/lib/emailCode.js';
import { FAST_REFRESH_MS, nextRefreshInterval, SLOW_REFRESH_MS, startPresenceRefresh } from '../src/lib/presenceRefresh.js';
import { allowRequest } from '../src/lib/rateLimit.js';
import { keyHeaders, publishableKey, secretKey } from '../supabase/functions/_shared/supabase-keys.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const withAuth = (value) => new Request('http://localhost', { headers: value ? { authorization: value } : {} });
const secret = 'test-only-secret-that-is-long-enough-123';

test('email codes work only for the same user, purpose, code and time window', () => {
  const now = 1_000_000;
  const base = { userId: 'user-1', purpose: 'update_profile', secret, now };
  const { code, challenge } = createEmailCode(base);
  assert.match(code, /^\d{6}$/);
  assert.equal(challenge.includes(code), false);
  assert.equal(verifyEmailCode({ ...base, code, challenge }), true);
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  assert.equal(verifyEmailCode({ ...base, code: wrong, challenge }), false);
  assert.equal(verifyEmailCode({ ...base, code, challenge, userId: 'user-2' }), false);
  assert.equal(verifyEmailCode({ ...base, code, challenge, purpose: 'verify_email' }), false);
  assert.equal(verifyEmailCode({ ...base, code, challenge, now: now + EMAIL_CODE_TTL_MS }), false);
  const [id, expires, mac] = challenge.split('.');
  assert.equal(verifyEmailCode({ ...base, code, challenge: `${id}.${Number(expires) + 60_000}.${mac}` }), false);
  assert.throws(() => createEmailCode({ ...base, secret: '' }));
});

test('cron routes stay closed when the secret is missing or wrong', () => {
  assert.equal(isAuthorizedCron(withAuth('Bearer abc'), ''), false);
  assert.equal(isAuthorizedCron(withAuth(''), 'abc'), false);
  assert.equal(isAuthorizedCron(withAuth('Bearer nope'), 'abc'), false);
  assert.equal(isAuthorizedCron(withAuth('Bearer abc'), 'abc'), true);
});

test('session identity comes from the token and only approved sessions manage others', () => {
  const payload = Buffer.from(JSON.stringify({ session_id: 'session-a' })).toString('base64url');
  assert.equal(sessionIdFromRequest(withAuth(`Bearer x.${payload}.y`)), 'session-a');
  assert.equal(sessionIdFromRequest(withAuth('Bearer broken')), '');
  assert.equal(canManageSessions({ status: 'approved', logged_out_at: null }), true);
  assert.equal(canManageSessions({ status: 'pending' }), false);
  assert.equal(canManageSessions({ status: 'revoked' }), false);
  assert.equal(canManageSessions(null), false);
});

test('session heartbeat writes only when something changed or it is stale', () => {
  const now = Date.parse('2026-12-24T10:00:00Z');
  const next = { deviceName: 'Chrome', platform: 'Windows', userAgent: 'ua' };
  const row = { device_name: 'Chrome', platform: 'Windows', user_agent: 'ua', logged_out_at: null, last_seen_at: new Date(now - 60_000).toISOString() };
  assert.equal(sessionNeedsWrite(row, next, now), false);
  assert.equal(sessionNeedsWrite({ ...row, logged_out_at: row.last_seen_at }, next, now), true);
  assert.equal(sessionNeedsWrite(row, { ...next, userAgent: 'other' }, now), true);
  assert.equal(sessionNeedsWrite({ ...row, last_seen_at: new Date(now - LAST_SEEN_WRITE_MS).toISOString() }, next, now), true);
});

test('rate limiter blocks after the limit and resets after the window', () => {
  const rule = { limit: 2, windowMs: 1000 };
  assert.deepEqual([0, 1, 2].map((at) => allowRequest('k', rule, at)), [true, true, false]);
  assert.equal(allowRequest('k', rule, 1000), true);
});

test('presence refresh is slow with Realtime, faster without it, and stops when hidden', (t) => {
  assert.equal(nextRefreshInterval(1000, 2000), SLOW_REFRESH_MS);
  assert.equal(nextRefreshInterval(0, 2000), FAST_REFRESH_MS);
  assert.equal(nextRefreshInterval(1000, 200_000), FAST_REFRESH_MS);
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const advance = (ms) => { for (let i = 0; i < ms; i += 5_000) t.mock.timers.tick(5_000); };
  let fetches = 0;
  const presence = startPresenceRefresh({ refresh: () => { fetches += 1; }, doc });
  advance(120_000);
  assert.equal(fetches, 6);
  doc.visibilityState = 'hidden';
  advance(600_000);
  assert.equal(fetches, 6);
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(fetches, 7);
  for (let i = 0; i < 4; i += 1) { presence.noteEvent(); advance(30_000); }
  assert.equal(fetches, 9);
  presence.stop();
  advance(600_000);
  assert.equal(fetches, 9);
});

test('no page can send arbitrary email or check its own security code', async () => {
  const route = await read('src/app/api/send-email/route.js');
  assert.doesNotMatch(route, /sendMail|nodemailer/);
  for (const path of ['src/app/login/page.jsx', 'src/app/profile/page.jsx']) {
    const page = await read(path);
    assert.doesNotMatch(page, /\/api\/send-email/);
    assert.doesNotMatch(page, /Math\.random/);
  }
});

test('Edge Functions accept both the new and the legacy Supabase keys', () => {
  const env = (values) => (name) => values[name];
  assert.equal(secretKey(env({ SUPABASE_SERVICE_ROLE_KEY: 'legacy' })), 'legacy');
  assert.equal(secretKey(env({ SUPABASE_SERVICE_ROLE_KEY: 'legacy', SUPABASE_SECRET_KEYS: '{"default":"sb_secret_x"}' })), 'sb_secret_x');
  assert.equal(secretKey(env({ SUPABASE_SERVICE_ROLE_KEY: 'legacy', SUPABASE_SECRET_KEYS: 'broken' })), 'legacy');
  assert.equal(publishableKey(env({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_x"}' })), 'sb_publishable_x');
  assert.deepEqual(keyHeaders('sb_secret_x'), { apikey: 'sb_secret_x' });
  assert.equal(keyHeaders('legacy').Authorization, 'Bearer legacy');
});
