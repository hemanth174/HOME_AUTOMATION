import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { requireAdmin } from '@/lib/adminServer';
import { ADMIN_EMAILS } from '@/lib/adminEmails';
import { dispatchNotification } from '@/lib/serverNotifications';

export const dynamic = 'force-dynamic';

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function getActiveTeam(admin) {
  const [{ data: staffRows, error }, { data: authData, error: authError }] = await Promise.all([
    admin.from('admin_staff').select('email').eq('role', 'sub_admin').eq('active', true),
    admin.auth.admin.listUsers({ perPage: 1000 }),
  ]);
  if (error) throw error;
  if (authError) throw authError;

  const usersByEmail = new Map((authData?.users || []).map((user) => [user.email?.trim().toLowerCase(), user]));
  const emails = [...new Set([...ADMIN_EMAILS, ...(staffRows || []).map((person) => person.email?.trim().toLowerCase()).filter(Boolean)])];
  return emails.map((email) => {
    const user = usersByEmail.get(email);
    const fallbackName = email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
    return { id: user?.id || null, email, name: user?.user_metadata?.full_name || user?.user_metadata?.name || fallbackName };
  });
}

function validRoomUrl(value, requestUrl, roomId) {
  try {
    const url = new URL(value);
    const requestOrigin = new URL(requestUrl).origin;
    return url.protocol === 'https:' || url.protocol === 'http:'
      ? url.origin === requestOrigin && url.pathname === `/meeting/${encodeURIComponent(roomId)}`
      : false;
  } catch {
    return false;
  }
}

export async function GET(request) {
  const auth = await requireAdmin(request, { permission: 'meetings' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const people = await getActiveTeam(auth.admin);
    return NextResponse.json({ people }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not load the admin team' }, { status: 500 });
  }
}

export async function POST(request) {
  const auth = await requireAdmin(request, { permission: 'meetings' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let payload;
  try {
    const body = await request.json();
    payload = body && typeof body === 'object' ? body : {};
  } catch {
    return NextResponse.json({ error: 'Invalid invitation request' }, { status: 400 });
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const roomId = typeof payload.roomId === 'string' ? payload.roomId : '';
  const roomUrl = typeof payload.roomUrl === 'string' ? payload.roomUrl : '';
  const title = typeof payload.title === 'string' ? payload.title.replace(/[\r\n\t]/g, ' ').trim().slice(0, 120) : 'VikaTech project meeting';
  if (!email.includes('@') || !/^[A-Za-z0-9_-]{8,80}$/.test(roomId) || !validRoomUrl(roomUrl, request.url, roomId)) {
    return NextResponse.json({ error: 'Choose an active admin and use a valid VikaTech call link' }, { status: 400 });
  }
  if (email === auth.user.email?.trim().toLowerCase()) {
    return NextResponse.json({ error: 'You are already hosting this call' }, { status: 400 });
  }

  let attendee;
  try {
    const team = await getActiveTeam(auth.admin);
    attendee = team.find((person) => person.email === email);
  } catch (error) {
    return NextResponse.json({ error: error.message || 'Could not verify this team member' }, { status: 500 });
  }
  if (!attendee) return NextResponse.json({ error: 'That email is not an active VikaTech admin team member' }, { status: 404 });

  const callId = randomBytes(12).toString('base64url');
  const expiresAt = new Date(Date.now() + 45_000).toISOString();
  const senderName = auth.user.user_metadata?.full_name || auth.user.email || 'VikaTech admin';
  if (attendee.id) {
    await dispatchNotification(auth.admin, {
      userId: attendee.id,
      type: 'meeting_call',
      title: `${senderName} is calling`,
      body: `Join ${title || 'the VikaTech meeting'}.`,
      url: roomUrl,
      dedupeKey: `meeting-call:${callId}`,
      data: {
        kind: 'incoming_call',
        callId,
        toUserId: attendee.id,
        expiresAt,
        meeting: {
          id: roomId,
          title: title || 'VikaTech project meeting',
          url: roomUrl,
          hostUserId: auth.user.id,
          hostName: senderName,
        },
        from: { id: auth.user.id, name: senderName },
      },
    }).catch(() => {});
  }

  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  if (!smtpUser || !smtpPass) {
    return NextResponse.json({ success: true, recipientUserId: attendee.id, emailSent: false, callId, expiresAt });
  }

  const safeTitle = escapeHtml(title || 'VikaTech project meeting');
  const safeSender = escapeHtml(senderName);
  const safeLink = escapeHtml(roomUrl);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number.parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: smtpUser, pass: smtpPass },
  });

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM || `VikaTech <${smtpUser}>`,
      to: email,
      subject: `${title || 'VikaTech project meeting'} | VikaTech call`,
      text: `${senderName} is calling you to join ${title || 'a VikaTech project meeting'}. Open the VikaTech meeting page: ${roomUrl}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#17202b"><p style="font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#758296">VikaTech project call</p><h1 style="font-size:22px">${safeTitle}</h1><p>${safeSender} invited you to join this VikaTech call.</p><p><a href="${safeLink}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#c8754d;color:#fff;text-decoration:none;font-weight:700">Open VikaTech meeting page</a></p><p style="font-size:13px;color:#758296">Sign in to VikaTech to join.</p></div>`,
    });
    return NextResponse.json({ success: true, recipientUserId: attendee.id, emailSent: true, callId, expiresAt });
  } catch {
    return NextResponse.json({ success: true, recipientUserId: attendee.id, emailSent: false, callId, expiresAt });
  }
}
