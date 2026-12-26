import { createHash, randomInt } from 'node:crypto';

export const LINK_CODE_MINUTES = 10;
export const DAILY_AI_LIMIT = 30;
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE = new RegExp(`^(?:/start(?:@\\w+)?\\s+)?([${LETTERS}]{10})$`, 'i');

export const newLinkCode = () => Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
export const hashLinkCode = (code) => createHash('sha256').update(code.toUpperCase()).digest('hex');
export const isMissingTelegramTables = (error) => /PGRST202|PGRST205|42P01/.test(error?.code || '');

export function aiDailyLimit(env) {
  const limit = Number.parseInt(env.TELEGRAM_AI_DAILY_LIMIT || '', 10);
  return Number.isInteger(limit) && limit >= 0 ? limit : DAILY_AI_LIMIT;
}

function maskEmail(email) {
  const [name, domain] = String(email || '').split('@');
  return domain ? `${name.slice(0, 2)}***@${domain}` : 'your account';
}

const welcome = (siteUrl) => [
  'Welcome to VikaTech Smart Home!',
  '',
  'This chat is not connected to a VikaTech account yet. To connect it:',
  `1. Open ${siteUrl}/settings?tab=telegram and log in.`,
  '2. In Settings > Telegram, press "Connect Telegram".',
  '3. Press "Open Telegram" and then Start, or send me the 10-character code shown there.',
  '',
  'After that you can control your own devices from this chat.',
].join('\n');

const connected = (email) => [
  `Connected to ${maskEmail(email)}.`,
  '',
  'Just talk to me normally, for example:',
  '- Which devices are on?',
  '- Turn on the bedroom light',
  '- Turn off the fan in 10 minutes',
  '',
  'Anyone who can use this chat can control your devices. Send /disconnect to stop.',
].join('\n');

// Decides whose home this chat may control. Returns { reply } or { userId }.
export async function resolveTelegramAccount({ admin, message, env, siteUrl }) {
  const chatId = message.chat.id;
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  const code = text.match(CODE)?.[1];

  const { data: link, error } = await admin.from('telegram_links').select('user_id').eq('chat_id', chatId).maybeSingle();
  if (error && !isMissingTelegramTables(error)) throw error;

  // A plain word can look like a code, so a connected chat must use /start CODE.
  if (code && !error && (!link || text.startsWith('/'))) {
    const name = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ')
      || message.from?.username || 'Telegram user';
    const { data: userId, error: connectError } = await admin.rpc('telegram_connect', {
      p_code_hash: hashLinkCode(code), p_chat_id: chatId, p_name: name,
    });
    if (/TELEGRAM_CHAT_LIMIT/.test(connectError?.message || '')) {
      return { reply: 'That account already has 5 connected chats. Remove one in Settings > Telegram first.' };
    }
    if (connectError) throw connectError;
    if (!userId) return { reply: 'That code is wrong, already used or expired. Please create a new one in Settings > Telegram.' };
    const { data } = await admin.auth.admin.getUserById(userId);
    return { reply: connected(data?.user?.email) };
  }

  const leaving = /^\/?disconnect(?:@\w+)?$/i.test(text);
  if (link) {
    if (leaving) {
      const { error: deleteError } = await admin.from('telegram_links').delete().eq('chat_id', chatId);
      if (deleteError) throw deleteError;
      return { reply: 'Disconnected. This chat can no longer control your devices.' };
    }
    const { data: approval, error: approvalError } = await admin.from('account_approval_requests')
      .select('account_status').eq('user_id', link.user_id).limit(1);
    if (approvalError) throw approvalError;
    if (['rejected', 'revoked'].includes(approval?.[0]?.account_status)) {
      return { reply: 'This VikaTech account is not active. Please contact VikaTech support.' };
    }
    return { userId: link.user_id };
  }

  // The first test chat keeps working without a link.
  const ownerChat = env.TELEGRAM_ALLOWED_CHAT_ID?.trim();
  const ownerId = env.TELEGRAM_TEST_USER_ID?.trim();
  if (ownerChat && ownerId && String(chatId) === ownerChat) {
    return leaving ? { reply: 'This test chat is set on the server, so it cannot be disconnected here.' } : { userId: ownerId, isOwnerChat: true };
  }
  return { reply: welcome(siteUrl) };
}

// Throws when the AI must not run. `reply` on the error is safe to show.
export async function countAiMessage({ admin, userId, limit, isOwnerChat }) {
  const { data: allowed, error } = await admin.rpc('telegram_use_ai', { p_user: userId, p_limit: limit });
  if (error) {
    if (isOwnerChat && isMissingTelegramTables(error)) return;
    throw error;
  }
  if (!allowed) {
    throw Object.assign(new Error('AI limit reached'), {
      reply: `You have used today's ${limit} assistant messages. Exact commands still work: "devices", "turn on <name>" or "turn off all".`,
    });
  }
}
