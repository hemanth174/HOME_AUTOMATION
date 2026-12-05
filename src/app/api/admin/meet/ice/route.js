import { createHmac } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/adminServer';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { headers: { 'Cache-Control': 'no-store' } };

function json(data, status = 200) {
  return NextResponse.json(data, { status, ...NO_STORE });
}

function getCredentialTtl(defaultValue) {
  const parsed = Number.parseInt(process.env.TURN_CREDENTIAL_TTL_SECONDS || '', 10);
  const ttl = Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
  return Math.min(Math.max(ttl, 300), 86_400);
}

function hasTurnRelay(iceServers) {
  return iceServers.some((server) => {
    const urls = Array.isArray(server?.urls) ? server.urls : [server?.urls];
    return Boolean(server?.username && server?.credential)
      && urls.some((url) => typeof url === 'string' && /^turns?:/i.test(url));
  });
}

export async function GET(request) {
  const auth = await requireAdmin(request, { permission: 'meetings' });
  if (auth.error) return json({ error: auth.error }, auth.status);

  const cloudflareKeyId = process.env.TURN_KEY_ID?.trim();
  const cloudflareKeySecret = process.env.TURN_KEY_API_TOKEN?.trim();
  if (cloudflareKeyId || cloudflareKeySecret) {
    if (!cloudflareKeyId || !cloudflareKeySecret) {
      return json({ error: 'Cloudflare TURN needs both TURN_KEY_ID and TURN_KEY_API_TOKEN.' }, 500);
    }

    try {
      const response = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cloudflareKeyId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloudflareKeySecret}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: getCredentialTtl(86_400) }),
          cache: 'no-store',
          signal: AbortSignal.timeout(8_000),
        },
      );

      if (!response.ok) {
        return json({ error: 'Cloudflare could not issue meeting relay credentials. Check the TURN key in Vercel.' }, 502);
      }

      const payload = await response.json();
      if (!Array.isArray(payload?.iceServers) || !hasTurnRelay(payload.iceServers)) {
        return json({ error: 'Cloudflare returned no usable TURN relay credentials.' }, 502);
      }

      return json({ iceServers: payload.iceServers, turnConfigured: true, turnProvider: 'cloudflare' });
    } catch {
      return json({ error: 'Could not reach Cloudflare TURN to create meeting credentials.' }, 502);
    }
  }

  // Optional Coturn-compatible fallback for teams running their own TURN service.
  const turnUrls = (process.env.TURN_URL || '').split(',').map((value) => value.trim()).filter(Boolean);
  const turnSecret = process.env.TURN_SECRET;
  if (turnUrls.length || turnSecret) {
    if (!turnUrls.length || !turnSecret) {
      return json({ error: 'Self-hosted TURN needs both TURN_URL and TURN_SECRET.' }, 500);
    }

    const expiry = Math.floor(Date.now() / 1000) + getCredentialTtl(3_600);
    const username = `${expiry}:${auth.user.id}`;
    const credential = createHmac('sha1', turnSecret).update(username).digest('base64');
    const iceServers = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: turnUrls.length === 1 ? turnUrls[0] : turnUrls, username, credential },
    ];
    return json({ iceServers, turnConfigured: true, turnProvider: 'custom' });
  }

  return json({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    turnConfigured: false,
    turnProvider: null,
  });
}
