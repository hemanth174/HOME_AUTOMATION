import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { requireAdmin } from '@/lib/adminServer';
import { ADMIN_EMAILS } from '@/lib/adminEmails';
import { createMeetingUrl } from '@/lib/adminMeetings';

export const dynamic = 'force-dynamic';

function safeText(value, maxLength = 120) {
  return String(value || '').replace(/[\r\n\t]/g, ' ').trim().slice(0, maxLength);
}

function escapeHtml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

async function activeTeamEmails(admin) {
  const { data, error } = await admin.from('admin_staff').select('email').eq('role', 'sub_admin').eq('active', true);
  if (error) throw error;
  return new Set([...ADMIN_EMAILS, ...(data || []).map((row) => row.email?.trim().toLowerCase()).filter(Boolean)]);
}

async function sendScheduleEmails(emails, meeting, url, hostName) {
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpUser || !smtpPass || !emails.length) return 0;

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number.parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: smtpUser, pass: smtpPass },
  });
  const safeTitle = escapeHtml(meeting.title);
  const safeHost = escapeHtml(hostName);
  const safeUrl = escapeHtml(url);
  const when = new Date(meeting.scheduled_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

  const results = await Promise.allSettled(emails.map((email) => transporter.sendMail({
    from: process.env.SMTP_FROM || `VikaTech <${smtpUser}>`,
    to: email,
    subject: `${meeting.title} | VikaTech meeting scheduled`,
    text: `${hostName} scheduled “${meeting.title}” for ${when}. Open the meeting page: ${url}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#17202b"><p style="font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#758296">VikaTech project meeting</p><h1 style="font-size:22px">${safeTitle}</h1><p>${safeHost} scheduled this meeting for <strong>${escapeHtml(when)}</strong>.</p><p><a href="${safeUrl}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#c8754d;color:#fff;text-decoration:none;font-weight:700">Open meeting page</a></p><p style="font-size:13px;color:#758296">Sign in to VikaTech to join.</p></div>`,
  })));
  return results.filter((result) => result.status === 'fulfilled').length;
}

export async function GET(request) {
  const auth = await requireAdmin(request, { permission: 'meetings' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data, error } = await auth.admin.from('vikatech_meetings')
    .select('*').order('created_at', { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: error.message || 'Could not load meeting history' }, { status: 500 });
  return NextResponse.json({ meetings: data || [] }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request) {
  const auth = await requireAdmin(request, { permission: 'meetings' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid meeting request' }, { status: 400 }); }

  const title = safeText(body?.title) || 'VikaTech project meeting';
  const mode = body?.mode === 'schedule' ? 'schedule' : 'start';
  const emails = [...new Set((Array.isArray(body?.inviteEmails) ? body.inviteEmails : [])
    .filter((email) => typeof email === 'string').map((email) => email.trim().toLowerCase()).filter((email) => email.includes('@')))].slice(0, 100);

  let scheduledAt = null;
  if (mode === 'schedule') {
    const parsed = new Date(body?.scheduledAt);
    if (!Number.isFinite(parsed.getTime()) || parsed.getTime() < Date.now() - 60_000 || parsed.getTime() > Date.now() + 366 * 24 * 60 * 60 * 1000) {
      return NextResponse.json({ error: 'Choose a meeting time within the next year' }, { status: 400 });
    }
    scheduledAt = parsed.toISOString();
  }

  let allowedEmails;
  try { allowedEmails = await activeTeamEmails(auth.admin); }
  catch (error) { return NextResponse.json({ error: error.message || 'Could not verify invited team members' }, { status: 500 }); }
  const hostEmail = auth.user.email?.trim().toLowerCase() || '';
  if (emails.some((email) => !allowedEmails.has(email))) {
    return NextResponse.json({ error: 'Choose only active VikaTech admin team members' }, { status: 400 });
  }
  const attendeeEmails = emails.filter((email) => email !== hostEmail);
  const hostName = safeText(auth.user.user_metadata?.full_name || auth.user.user_metadata?.name || hostEmail, 100);
  const meeting = {
    id: randomBytes(9).toString('base64url').slice(0, 12),
    title,
    host_user_id: auth.user.id,
    host_email: hostEmail,
    host_name: hostName,
    status: mode === 'schedule' ? 'scheduled' : 'live',
    scheduled_at: scheduledAt,
    started_at: mode === 'start' ? new Date().toISOString() : null,
    ended_at: null,
    attendee_emails: attendeeEmails,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await auth.admin.from('vikatech_meetings').insert(meeting).select('*').single();
  if (error) return NextResponse.json({ error: error.message || 'Could not create the meeting' }, { status: 500 });

  const url = createMeetingUrl(data, new URL(request.url).origin);
  let emailSentCount = 0;
  if (mode === 'schedule' && attendeeEmails.length) {
    try { emailSentCount = await sendScheduleEmails(attendeeEmails, data, url, hostName); } catch {}
  }

  return NextResponse.json({ meeting: data, url, emailSentCount }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
