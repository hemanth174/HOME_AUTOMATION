import { NextResponse } from 'next/server';
import { authenticateUser, getStaffRole } from '@/lib/adminServer';
import { canManageSessions, sessionIdFromRequest } from '@/lib/deviceSessionServer';
import { allowRequest } from '@/lib/rateLimit';
import { hashLinkCode, isMissingTelegramTables, LINK_CODE_MINUTES, newLinkCode } from '@/lib/telegramAccounts.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store, private' } });

function serverError(error) {
  if (isMissingTelegramTables(error)) {
    return reply({ error: 'Telegram is not set up yet. Please try again later.', code: 'TELEGRAM_NOT_CONFIGURED' }, 503);
  }
  console.error('Telegram link failed:', error?.message);
  return reply({ error: 'Could not update Telegram. Please try again.' }, 500);
}

// A waiting browser or unapproved account must not gain control through Telegram.
async function authorize(request) {
  const auth = await authenticateUser(request);
  if (auth.error) return { denied: reply({ error: auth.error }, auth.status) };
  const { data: session, error } = await auth.admin.from('user_devices').select('status, logged_out_at')
    .eq('user_id', auth.user.id).eq('device_id', sessionIdFromRequest(request)).maybeSingle();
  if (error) return { denied: serverError(error) };
  if (!canManageSessions(session)) return { denied: reply({ error: 'Approve this device in Settings > Devices first.' }, 403) };
  const { data: approval, error: approvalError } = await auth.admin.from('account_approval_requests')
    .select('account_status').eq('user_id', auth.user.id).limit(1);
  if (approvalError) return { denied: serverError(approvalError) };
  if (approval?.[0]?.account_status !== 'approved' && !(await getStaffRole(auth.admin, auth.user))) {
    return { denied: reply({ error: 'Your account must be approved before you can connect Telegram.' }, 403) };
  }
  return auth;
}

export async function GET(request) {
  const auth = await authorize(request);
  if (auth.denied) return auth.denied;
  const { data, error } = await auth.admin.from('telegram_links').select('id, telegram_name, created_at')
    .eq('user_id', auth.user.id).order('created_at');
  return error ? serverError(error) : reply({ chats: data || [] });
}

export async function POST(request) {
  const auth = await authorize(request);
  if (auth.denied) return auth.denied;
  if (!allowRequest(`telegram-link:${auth.user.id}`, { limit: 5, windowMs: 60_000 })) {
    return reply({ error: 'Please wait a minute before creating another code.' }, 429);
  }
  const code = newLinkCode();
  const expiresAt = new Date(Date.now() + LINK_CODE_MINUTES * 60_000).toISOString();
  const { error } = await auth.admin.from('telegram_link_codes')
    .upsert({ user_id: auth.user.id, code_hash: hashLinkCode(code), expires_at: expiresAt }, { onConflict: 'user_id' });
  if (error) return serverError(error);
  const bot = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '') || 'vikatechV1bot';
  return reply({ code, expiresAt, bot, url: `https://t.me/${bot}?start=${code}` });
}

export async function DELETE(request) {
  const auth = await authorize(request);
  if (auth.denied) return auth.denied;
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return reply({ error: 'Choose a chat to disconnect.' }, 400);
  const { error } = await auth.admin.from('telegram_links').delete().eq('id', id).eq('user_id', auth.user.id);
  return error ? serverError(error) : reply({ ok: true });
}
