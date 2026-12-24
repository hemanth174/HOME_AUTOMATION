import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';

export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
export const EMAIL_CODE_PURPOSES = new Set(['verify_email', 'update_profile']);

function sign(value, secret) {
  if (!secret || secret.length < 32) {
    throw new Error('PROVISIONING_ENCRYPTION_KEY must be set to at least 32 characters');
  }
  return createHmac('sha256', `vikatech-email-code-v1:${secret}`).update(value).digest('base64url');
}

const same = (left, right) => {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
};

// The browser only receives a signed challenge. It never receives the code, so
// the code has to come from the account's inbox.
export function createEmailCode({ userId, purpose, secret, now = Date.now() }) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const id = randomUUID();
  const expires = now + EMAIL_CODE_TTL_MS;
  const mac = sign([id, expires, purpose, userId, code].join('|'), secret);
  return { code, challenge: `${id}.${expires}.${mac}` };
}

export function verifyEmailCode({ challenge, code, userId, purpose, secret, now = Date.now() }) {
  if (typeof challenge !== 'string' || challenge.length > 200 || !/^\d{6}$/.test(String(code))) return false;
  const [id, expires, mac, extra] = challenge.split('.');
  if (!id || !mac || extra !== undefined || !(Number(expires) > now)) return false;
  return same(mac, sign([id, expires, purpose, userId, code].join('|'), secret));
}

export const challengeId = (challenge) => String(challenge || '').split('.')[0].slice(0, 64);
