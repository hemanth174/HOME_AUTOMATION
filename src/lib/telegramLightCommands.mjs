import { isBoardOnline } from './boardPresence.js';
import { buildHome, checkPlan, dayNames, localParts, OFF_TOPIC, recallChat, rememberChat, safeTimeZone } from './telegramAssistant.mjs';

const HELP = [
  'Hi! I am your VikaTech assistant. Just talk to me normally, for example:',
  '- Turn on the bedroom light',
  '- Which devices are on?',
  '- Turn off the fan in 10 minutes',
  '- Turn on the hall light every day at 6:30 pm',
  '- What was switched today?',
].join('\n');
const ASSISTANT_DOWN = 'My assistant is not available right now, but you can still send "devices", "turn on <name>" or "turn off all".';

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
  if (/^\/?(?:start|help)(?:@\w+)?$/i.test(input)) return { reply: HELP };
  if (/^\/?(?:devices|status)(?:@\w+)?$/i.test(input)) return { reply: listDevices(devices, boards, now) };

  const stateFirst = input.match(/^\/(on|off)(?:@\w+)?\s+(.+)$/i)
    || input.match(/^(?:please\s+)?(?:turn|switch)\s+(on|off)\s+(.+)$/i);
  const stateLast = stateFirst ? null : input.match(/^(?:please\s+)?(?:turn|switch)\s+(.+?)\s+(on|off)$/i);
  if (!stateFirst && !stateLast) return { reply: HELP, unclear: true };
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
    return { reply: 'That name matches multiple devices. Use the board and device name shown in /devices.', unclear: true };
  }
  // "all lights" stays unsupported: devices have no type, so it would also switch fans.
  if (/^(?:all|everything|all devices)$/.test(target)) {
    return devices.length ? { all: true, isOn } : { reply: 'No devices are registered for this account.' };
  }
  return { reply: 'I could not find that device. Use /devices for exact names.', unclear: true };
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

async function switchDevices({ admin, userId, boards, switches, label, now, feedback }) {
  const online = (device) => isBoardOnline(boards.find((board) => board.id === device.board_id), now);
  const changes = switches.filter(({ device, isOn }) => device.is_on !== isOn);

  if (switches.length === 1 && !changes.length) {
    const { device, isOn } = switches[0];
    return typeof device.feedback_on === 'boolean' && device.feedback_on !== isOn
      ? `${device.name} is set to ${word(isOn)}, but the wire feedback says ${word(device.feedback_on)}. Please check it.`
      : `${device.name} is already set to ${word(isOn)}.`;
  }
  if (!changes.length) return 'Those devices are already set that way.';

  const saved = [];
  for (const isOn of [true, false]) {
    const group = changes.filter((item) => item.isOn === isOn);
    if (!group.length) continue;
    const { data, error } = await admin.from('devices')
      .update({ is_on: isOn, last_changed: new Date(now).toISOString() })
      .eq('user_id', userId).is('deleted_at', null).in('id', group.map((item) => item.device.id)).select('id');
    if (error && !saved.length) throw error;
    const ids = new Set((data || []).map((row) => row.id));
    const done = group.filter((item) => ids.has(item.device.id));
    saved.push(...done);
    if (label && done.length) {
      await saveActivity(admin, { user_id: userId, device_id: null, device_name: label, action: `turned ${word(isOn)}` });
    } else {
      for (const { device } of done) {
        await saveActivity(admin, { user_id: userId, device_id: device.id, device_name: device.name, action: `turned ${word(isOn)}` });
      }
    }
  }
  if (!saved.length) throw new Error('Device update was not saved');

  if (switches.length === 1) {
    const { device, isOn } = saved[0];
    if (!online(device)) {
      return `${device.name}: ${word(isOn)} is saved, but its board looks offline, so it may not have switched.`;
    }
    return await waitForFeedback(admin, userId, device, isOn, feedback)
      ? `${device.name} is now ${word(isOn)} (confirmed by feedback).`
      : `${device.name}: ${word(isOn)} command sent. No feedback confirmation yet.`;
  }
  const lines = [true, false].map((isOn) => {
    const names = saved.filter((item) => item.isOn === isOn).map((item) => item.device.name);
    return names.length ? `${word(isOn)} command sent to ${names.length} device${names.length === 1 ? '' : 's'}: ${names.join(', ')}.` : '';
  });
  const offline = saved.filter((item) => !online(item.device)).map((item) => item.device.name);
  if (saved.length < changes.length) lines.push(`${changes.length - saved.length} could not be updated.`);
  if (offline.length) lines.push(`Board looks offline for: ${offline.join(', ')}. They may not have switched.`);
  return lines.filter(Boolean).join('\n').slice(0, TELEGRAM_TEXT_LIMIT);
}

// Saves a one-time alarm or a weekly schedule, using the same rules as the app.
async function saveTimer({ admin, userId, plan, schedules, alarms, timeZone }) {
  const at = plan.type === 'alarm' ? localParts(plan.at, timeZone) : null;
  const time = at ? at.time : plan.time;
  const days = at ? [at.day] : plan.days;
  const when = at ? `once on ${at.date} at ${time}` : `${dayNames(days)} at ${time}`;
  const free = [];
  const busy = [];
  for (const device of plan.devices) {
    const clash = schedules.some((item) => item.device_id === device.id && item.enabled !== false
        && String(item.time || '').slice(0, 5) === time
        && (item.run_date ? Boolean(at) && String(item.run_date).slice(0, 10) === at.date : (item.days || []).some((day) => days.includes(day))))
      || (Boolean(at) && alarms.some((item) => item.device_id === device.id && Math.abs(Date.parse(item.trigger_at) - plan.at) < 60_000));
    (clash ? busy : free).push(device);
  }
  const names = (list) => list.map((device) => device.name).join(', ');
  const busyText = busy.length ? `${names(busy)} already has a timer at that time, so I did not add another.` : '';
  if (!free.length) return busyText;
  const { error } = plan.type === 'alarm'
    ? await admin.from('alarms').insert(free.map((device) => ({
      user_id: userId, device_id: device.id, action: plan.isOn, trigger_at: new Date(plan.at).toISOString(), fired: false,
    })))
    : await admin.from('schedules').insert(free.map((device) => ({
      user_id: userId, device_id: device.id, action: plan.isOn, time, days, enabled: true, run_date: null,
    })));
  if (error) throw error;
  return [`Saved: ${names(free)} will turn ${word(plan.isOn)} ${when} (${timeZone}). You can change or delete it in the VikaTech app.`, busyText]
    .filter(Boolean).join('\n');
}

async function loadHomeDetails(admin, userId) {
  const mine = (table, columns) => admin.from(table).select(columns).eq('user_id', userId);
  const results = await Promise.all([
    mine('schedules', 'device_id, time, days, action, enabled, run_date').is('deleted_at', null),
    mine('alarms', 'device_id, trigger_at, action').is('deleted_at', null).eq('fired', false),
    mine('presets', 'name, actions').is('deleted_at', null),
    mine('activity_logs', 'created_at, device_name, action, triggered_by').is('deleted_at', null)
      .order('created_at', { ascending: false }).limit(40),
    mine('user_settings', 'timezone').maybeSingle(),
  ]);
  const failed = results.find((result) => result.error);
  if (failed) throw failed.error;
  const [schedules, alarms, presets, activity, settings] = results.map((result) => result.data);
  return {
    schedules: schedules || [], alarms: alarms || [], presets: presets || [], activity: activity || [],
    timeZone: safeTimeZone(settings?.timezone || 'Asia/Kolkata'),
  };
}

export async function runTelegramLightCommand({
  admin, userId, message, assistant = null, now = Date.now(), feedback = { attempts: 4, delayMs: 1000 },
}) {
  if (typeof message.text !== 'string') return 'I can only read text messages for now. Try the microphone on your phone keyboard.';
  const text = message.text.trim();
  if (text.length > 500) return 'That message is too long. Please send a shorter one.';

  // The service key skips row-level security, so owner and Trash are filtered here.
  const [deviceResult, boardResult] = await Promise.all([
    admin.from('devices').select('id, name, is_on, feedback_on, board_id, last_changed')
      .eq('user_id', userId).is('deleted_at', null).order('relay_index'),
    admin.from('boards').select('id, name, board_identifier, last_seen')
      .eq('user_id', userId).is('deleted_at', null),
  ]);
  if (deviceResult.error || boardResult.error) throw deviceResult.error || boardResult.error;
  const devices = deviceResult.data || [];
  const boards = boardResult.data || [];
  // Includes the account, so a chat that changes account starts with no memory.
  const chatId = `${userId}:${message.chat?.id}`;
  const finish = (reply) => { rememberChat(chatId, text, reply, now); return reply; };

  // Exact commands run without AI, so basic control still works if Gemini is down.
  const command = parseTelegramLightCommand(text, devices, boards, now);
  if (command.reply && !command.unclear) return finish(command.reply);

  const ageSeconds = now / 1000 - Number(message.date);
  if (!(ageSeconds <= MAX_MESSAGE_AGE_SECONDS)) {
    return 'That message arrived late, so I did not act on it. Please send it again.';
  }
  const act = (switches, label) => switchDevices({ admin, userId, boards, switches, label, now, feedback });
  if (command.all) return finish(await act(devices.map((device) => ({ device, isOn: command.isOn })), 'All Devices'));
  if (command.device) return finish(await act([command]));
  if (!assistant || text.startsWith('/')) return command.reply;

  const details = await loadHomeDetails(admin, userId);
  const { timeZone } = details;
  let plan = null;
  try {
    const home = buildHome({ devices, boards, now, ...details });
    plan = checkPlan(await assistant({ text, home, history: recallChat(chatId, now) }), devices, timeZone, now);
  } catch (error) {
    if (error?.reply) return error.reply;
    console.error('Telegram assistant failed:', error?.message);
    return ASSISTANT_DOWN;
  }
  if (!plan) return 'Sorry, I did not understand that clearly, so I changed nothing. Could you say it another way?';
  // Not remembered, so a trick cannot be built up over several messages.
  if (plan.type === 'off_topic') return OFF_TOPIC;
  if (plan.type === 'answer') return finish(plan.text);
  if (plan.type === 'switch') return finish(await act(plan.switches));
  return finish(await saveTimer({ admin, userId, plan, timeZone, schedules: details.schedules, alarms: details.alarms }));
}
