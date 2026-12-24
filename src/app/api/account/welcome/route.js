import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/adminServer';
import { welcomeEmail } from '@/lib/emailTemplates';
import { sendMail } from '@/lib/mailer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NEW_ACCOUNT_MS = 10 * 60 * 1000;

// A new account may have no session until its email is confirmed. This route
// therefore takes only the new user's ID: the address comes from the account,
// the text is fixed, and each account can receive it once.
export async function POST(request) {
  const body = await request.json().catch(() => ({}));
  const userId = typeof body?.userId === 'string' ? body.userId : '';
  const done = () => NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  const admin = getAdminSupabase();
  if (!admin || !UUID.test(userId)) return done();

  const { data, error } = await admin.auth.admin.getUserById(userId);
  const user = data?.user;
  if (error || !user?.email || user.app_metadata?.welcome_sent ||
      Date.now() - new Date(user.created_at).getTime() > NEW_ACCOUNT_MS) return done();

  const { error: markError } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: { ...user.app_metadata, welcome_sent: true },
  });
  if (markError) return done();
  try { await sendMail({ to: user.email, ...welcomeEmail() }); }
  catch (mailError) { console.warn('Welcome email failed:', mailError.message); }
  return done();
}
