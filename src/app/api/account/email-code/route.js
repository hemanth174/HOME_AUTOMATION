import { NextResponse } from 'next/server';
import { authenticateUser } from '@/lib/adminServer';
import { challengeId, createEmailCode, EMAIL_CODE_PURPOSES, verifyEmailCode } from '@/lib/emailCode';
import { verificationCodeEmail } from '@/lib/emailTemplates';
import { sendMail } from '@/lib/mailer';
import { allowRequest } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store, private' };
const reply = (body, status = 200) => NextResponse.json(body, { status, headers });

// POST { purpose } emails a code to the signed-in account's own address.
// POST { purpose, challenge, code } checks it on the server.
export async function POST(request) {
  const auth = await authenticateUser(request);
  if (auth.error) return reply({ error: auth.error }, auth.status);
  const body = await request.json().catch(() => ({}));
  const purpose = typeof body?.purpose === 'string' ? body.purpose : '';
  if (!EMAIL_CODE_PURPOSES.has(purpose)) return reply({ error: 'Choose a valid verification type.' }, 400);
  const secret = process.env.PROVISIONING_ENCRYPTION_KEY;
  const userId = auth.user.id;

  try {
    if (body.challenge !== undefined) {
      if (!allowRequest(`code-try:${userId}:${challengeId(body.challenge)}`, { limit: 5, windowMs: 10 * 60_000 }) ||
          !allowRequest(`code-try:${userId}`, { limit: 15, windowMs: 10 * 60_000 })) {
        return reply({ error: 'Too many attempts. Request a new code in a few minutes.' }, 429);
      }
      if (!verifyEmailCode({ challenge: body.challenge, code: body.code, userId, purpose, secret })) {
        return reply({ error: 'Incorrect or expired verification code.' }, 400);
      }
      return reply({ verified: true });
    }

    if (!auth.user.email) return reply({ error: 'This account has no email address.' }, 400);
    if (!allowRequest(`code-send:${userId}`, { limit: 4, windowMs: 10 * 60_000 })) {
      return reply({ error: 'Please wait a few minutes before requesting another code.' }, 429);
    }
    const { code, challenge } = createEmailCode({ userId, purpose, secret });
    await sendMail({ to: auth.user.email, ...verificationCodeEmail(code, purpose) });
    return reply({ challenge });
  } catch (error) {
    console.error('Email code request failed:', error);
    return reply({ error: 'Could not send or check the verification code. Please try again.' }, 503);
  }
}
