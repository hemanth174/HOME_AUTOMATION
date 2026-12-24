import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/adminServer';
import { isAuthorizedCron } from '@/lib/cronAuth';
import { runActivityLogReports } from '@/lib/activityLogReports';
import { sendMail } from '@/lib/mailer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function GET(request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return NextResponse.json({ error: 'SMTP is not configured' }, { status: 503 });
  }
  const admin = getAdminSupabase();
  if (!admin) return NextResponse.json({ error: 'Admin service is not configured' }, { status: 503 });
  const stats = await runActivityLogReports({ admin, sendMail });
  return NextResponse.json({ ok: stats.errors.length === 0, ...stats }, { status: stats.errors.length ? 500 : 200 });
}
