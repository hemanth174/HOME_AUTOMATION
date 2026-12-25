import { isBoardOnline } from './boardPresence.js';

const HELP = [
  'Send me one of these:',
  '/devices - list your devices',
  '/on Bedroom Light',
  '/off Bedroom Light',
  '/on all or /off all',
  'You can also type "turn on Bedroom Light".',
].join('\n');

// Telegram keeps messages while the server is down. An old "turn on" must not
// switch a relay hours later when the server comes back.
const MAX_MESSAGE_AGE_SECONDS = 120;
const TELEGRAM_TEXT_LIMIT = 4000;

function normalize(value) {
  return String(value || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}

const word = (on) => (on ? 'ON' : 'OFF');

function listDevices(devices, boards, now) {
  if (!devices.length) return 'No devices are registered for this account.';
  const lines = devices.map((device) => {
    const board = boards.find((item) => item.id === device.board_id);
    const offline = isBoardOnline(board, now) ? '' : ' (board offline)';
    return `${board?.name || 'Board'} / ${device.name}: ${device.is_on ? 'on' : 'off'}${offline}`;
  });
  const text = lines.join('\n');
  return text.length > TELEGRAM_TEXT_LIMIT ? `${text.slice(0, TELEGRAM_TEXT_LIMIT)}\n...` : text;
}

export function parseTelegramLightCommand(text, devices, boards, now = Date.now()) {
  const input = String(text || '').trim();
  if (/^\/(?:start|help)(?:@\w+)?$/i.test(input)) return { reply: HELP };
  if (/^\/(?:devices|status)(?:@\w+)?$/i.test(input)) return { reply: listDevices(devices, boards, now) };

  const stateFirst = input.match(/^\/(on|off)(?:@\w+)?\s+(.+)$/i)
    || input.match(/^(?:please\s+)?(?:turn|switch)\s+(on|off)\s+(.+)$/i);
  const stateLast = stateFirst ? null : input.match(/^(?:please\s+)?(?:turn|switch)\s+(.+?)\s+(on|off)$/i);
  if (!stateFirst && !stateLast) return { reply: HELP };
  const isOn = (stateFirst ? stateFirst[1] : stateLast[2]).toLowerCase() === 'on';
  const target = normalize(stateFirst ? stateFirst[2] : stateLast[1]).replace(/^the\s+/, '');
  if (!target) return { reply: 'Name one device, for example /on Bedroom Light.' };

  const matches = devices.filter((device) => {
    const board = boards.find((item) => item.id === device.board_id);
    return [device.name, `${board?.name || ''} ${device.name}`, `${board?.board_identifier || ''} ${device.name}`]
      .some((name) => normalize(name) === target);
  });
  if (matches.length === 1) return { device: matches[0], isOn };
  if (matches.length) {
    return { reply: 'That name matches multiple devices. Use the board and device name shown in /devices.' };
  }
  // "all lights" stays unsupported: devices have no type, so it would also switch fans.
  if (/^(?:all|everything|all devices)$/.test(target)) {
    return devices.length ? { all: true, isOn } : { reply: 'No devices are registered for this account.' };
  }
  return { reply: 'I could not find that device. Use /devices for exact names.' };
}

async function saveActivity(admin, row) {
  try {
    const { error } = await admin.from('activity_logs').insert({ ...row, triggered_by: 'Telegram' });
    if (error) console.warn('Telegram activity log failed:', error.message);
  } catch (error) {
    console.warn('Telegram activity log failed:', error?.message);
  }
}

// Waits briefly for the wire feedback to change, so the reply can say what really happened.
async function waitForFeedback(admin, userId, device, isOn, { attempts, delayMs }) {
  if (typeof device.feedback_on !== 'boolean' || device.feedback_on === isOn) return false;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const { data, error } = await admin.from('devices').select('feedback_on')
      .eq('id', device.id).eq('user_id', userId).maybeSingle();
    if (error) return false;
    if (data?.feedback_on === isOn) return true;
  }
  return false;
}

export async function runTelegramLightCommand({
  admin, userId, message, now = Date.now(), feedback = { attempts: 4, delayMs: 1000 },
}) {
  if (typeof message.text !== 'string') return 'I can only read text messages. Send /help to see the commands.';
  if (message.text.length > 200) return 'That message is too long. Send /help to see the commands.';

  // The service key skips row-level security, so owner and Trash are filtered here.
  const [deviceResult, boardResult] = await Promise.all([
    admin.from('devices').select('id, name, is_on, feedback_on, board_id')
      .eq('user_id', userId).is('deleted_at', null).order('relay_index'),
    admin.from('boards').select('id, name, board_identifier, last_seen')
      .eq('user_id', userId).is('deleted_at', null),
  ]);
  if (deviceResult.error || boardResult.error) throw deviceResult.error || boardResult.error;
  const devices = deviceResult.data || [];
  const boards = boardResult.data || [];

  const command = parseTelegramLightCommand(message.text, devices, boards, now);
  if (command.reply) return command.reply;

  const ageSeconds = now / 1000 - Number(message.date);
  if (!(ageSeconds <= MAX_MESSAGE_AGE_SECONDS)) {
    return 'That command arrived late, so I did not run it. Please send it again.';
  }

  const { isOn } = command;
  const change = { is_on: isOn, last_changed: new Date(now).toISOString() };
  const online = (device) => isBoardOnline(boards.find((board) => board.id === device.board_id), now);

  if (command.all) {
    const targets = devices.filter((device) => device.is_on !== isOn);
    if (!targets.length) return `All devices are already set to ${word(isOn)}.`;
    const { data, error } = await admin.from('devices').update(change)
      .eq('user_id', userId).in('id', targets.map((device) => device.id)).select('id');
    if (error) throw error;
    const saved = new Set((data || []).map((row) => row.id));
    if (!saved.size) throw new Error('Device update was not saved');
    await saveActivity(admin, {
      user_id: userId, device_id: null, device_name: 'All Devices', action: `turned ${word(isOn)}`,
    });
    const offline = targets.filter((device) => saved.has(device.id) && !online(device)).length;
    return `${word(isOn)} command sent to ${saved.size} device${saved.size === 1 ? '' : 's'}.`
      + (saved.size < targets.length ? ` ${targets.length - saved.size} could not be updated.` : '')
      + (offline ? ` Board looks offline for ${offline} of them.` : '');
  }

  const { device } = command;
  if (device.is_on === isOn) {
    return typeof device.feedback_on === 'boolean' && device.feedback_on !== isOn
      ? `${device.name} is set to ${word(isOn)}, but the wire feedback says ${word(device.feedback_on)}. Please check it.`
      : `${device.name} is already set to ${word(isOn)}.`;
  }
  const { data, error } = await admin.from('devices').update(change)
    .eq('id', device.id).eq('user_id', userId).select('id').maybeSingle();
  if (error || !data) throw error || new Error('Device update was not saved');
  await saveActivity(admin, {
    user_id: userId, device_id: device.id, device_name: device.name, action: `turned ${word(isOn)}`,
  });
  if (!online(device)) {
    return `${device.name}: ${word(isOn)} is saved, but its board looks offline, so it may not have switched.`;
  }
  return await waitForFeedback(admin, userId, device, isOn, feedback)
    ? `${device.name} is now ${word(isOn)} (confirmed by feedback).`
    : `${device.name}: ${word(isOn)} command sent. No feedback confirmation yet.`;
}
