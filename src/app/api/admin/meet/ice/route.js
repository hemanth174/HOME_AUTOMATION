import { createHmac } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminServer';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const auth = await requireAdmin(request, { permission: 'meetings' });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
  const turnUrls = (process.env.TURN_URL || '').split(',').map((value) => value.trim()).filter(Boolean);
  const turnSecret = process.env.TURN_SECRET;
  if (turnUrls.length && turnSecret) {
    const ttl = Math.min(Math.max(Number.parseInt(process.env.TURN_CREDENTIAL_TTL_SECONDS || '3600', 10) || 3600, 300), 86400);
    const expiry = Math.floor(Date.now() / 1000) + ttl;
    const username = `${expiry}:${auth.user.id}`;
    const credential = createHmac('sha1', turnSecret).update(username).digest('base64');
    iceServers.push({ urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls, username, credential });
  }

  return NextResponse.json({ iceServers, turnConfigured: iceServers.length > 1 }, { headers: { 'Cache-Control': 'no-store' } });
}
