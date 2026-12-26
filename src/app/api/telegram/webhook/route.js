import { timingSafeEqual } from 'node:crypto';
import { getAdminSupabase } from '@/lib/adminServer';
import { allowRequest } from '@/lib/rateLimit';
import { aiDailyLimit, countAiMessage, resolveTelegramAccount } from '@/lib/telegramAccounts.mjs';
import { askGemini, assistantConfig } from '@/lib/telegramAssistant.mjs';
import { runTelegramLightCommand } from '@/lib/telegramLightCommands.mjs';

export const runtime = 'nodejs';
export const maxDuration = 30;

function validSecret(received, expected) {
  if (!received || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function replyToTelegram(token, chatId, text) {
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Telegram sendMessage returned ${response.status}`);
}

// Two callers use this endpoint:
// - n8n calls it with ?reply=n8n and sends the returned `reply` text itself.
// - Telegram can call it directly; then the app sends the reply with the bot token.
export async function POST(request) {
  const viaN8n = new URL(request.url).searchParams.get('reply') === 'n8n';
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!secret || (!viaN8n && !token)) {
    return Response.json({ error: 'Telegram integration is not configured' }, { status: 503 });
  }
  if (!validSecret(request.headers.get('x-telegram-bot-api-secret-token'), secret)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let update;
  try { update = await request.json(); }
  catch { return Response.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const message = update?.message;
  const chatId = message?.chat?.id;
  // Groups are ignored: everyone in a group could control the home.
  if (!Number.isSafeInteger(chatId) || message.chat.type !== 'private' || message.from?.is_bot) {
    return Response.json({ ok: true, reply: '' });
  }
  if (!allowRequest(`telegram:${chatId}`, { limit: 30, windowMs: 60_000 })) {
    return Response.json({ ok: true, reply: '' });
  }

  const admin = getAdminSupabase();
  if (!admin) return Response.json({ error: 'Account service is not configured' }, { status: 503 });
  try {
    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin).trim().replace(/\/$/, '');
    const account = await resolveTelegramAccount({ admin, message, env: process.env, siteUrl });
    const config = assistantConfig(process.env);
    const assistant = config && (async (input) => {
      await countAiMessage({ admin, ...account, limit: aiDailyLimit(process.env) });
      return askGemini({ ...input, ...config });
    });
    const reply = account.reply
      ?? await runTelegramLightCommand({ admin, userId: account.userId, message, assistant });
    if (!viaN8n) await replyToTelegram(token, message.chat.id, reply);
    return Response.json({ ok: true, reply });
  } catch (error) {
    console.error('Telegram light command failed:', error);
    return Response.json({ error: 'Command could not be completed' }, { status: 500 });
  }
}
