import test from 'node:test';
import assert from 'node:assert/strict';
import { askGemini, assistantConfig } from '../src/lib/telegramAssistant.mjs';
import { parseTelegramLightCommand, runTelegramLightCommand } from '../src/lib/telegramLightCommands.mjs';

const boards = [
  { id: 'bed', name: 'Bedroom', board_identifier: 'board-bed' },
  { id: 'hall', name: 'Hall', board_identifier: 'board-hall' },
];
const devices = [
  { id: 'a', name: 'Light', board_id: 'bed', is_on: false },
  { id: 'b', name: 'Light', board_id: 'hall', is_on: true },
  { id: 'c', name: 'Fan', board_id: 'bed', is_on: false },
];

test('requires a unique exact device or board-qualified name', () => {
  assert.match(parseTelegramLightCommand('/on Light', devices, boards).reply, /multiple/i);
  assert.deepEqual(parseTelegramLightCommand('/on Bedroom Light', devices, boards), { device: devices[0], isOn: true });
  assert.deepEqual(parseTelegramLightCommand('turn off Hall Light', devices, boards), { device: devices[1], isOn: false });
});

test('rejects ambiguous, compound, or unsupported commands', () => {
  assert.equal(parseTelegramLightCommand('/on Bedroom Light and Hall Light', devices, boards).device, undefined);
  assert.equal(parseTelegramLightCommand('turn on all lights', devices, boards).device, undefined);
  assert.equal(parseTelegramLightCommand('/on Bedroom', devices, boards).device, undefined);
  assert.match(parseTelegramLightCommand('/devices', devices, boards).reply, /Bedroom \/ Light: off/);
});

const NOW = Date.parse('2026-12-25T10:00:00Z');
const OWNER = 'owner';

// Small in-memory stand-in for the Supabase query builder.
function fakeAdmin({ online = true, feedbackFollows = true, failLogs = false } = {}) {
  const db = {
    boards: [
      { id: 'bed', user_id: OWNER, name: 'Bedroom', board_identifier: 'b1', deleted_at: null, last_seen: new Date(online ? NOW : NOW - 3_600_000).toISOString() },
      { id: 'other', user_id: 'someone-else', name: 'Other', board_identifier: 'b2', deleted_at: null, last_seen: new Date(NOW).toISOString() },
    ],
    devices: [
      { id: 'a', user_id: OWNER, board_id: 'bed', name: 'Light', is_on: false, feedback_on: false, deleted_at: null },
      { id: 'b', user_id: OWNER, board_id: 'bed', name: 'Fan', is_on: true, feedback_on: true, deleted_at: null },
      { id: 'trash', user_id: OWNER, board_id: 'bed', name: 'Old Lamp', is_on: false, feedback_on: false, deleted_at: '2026-12-01' },
      { id: 'x', user_id: 'someone-else', board_id: 'other', name: 'Heater', is_on: false, feedback_on: false, deleted_at: null },
    ],
    activity_logs: [], schedules: [], alarms: [], presets: [], user_settings: [{ user_id: OWNER, timezone: 'Asia/Kolkata' }],
  };
  const from = (table) => {
    const filters = [];
    let patch = null;
    const run = (single) => {
      const rows = db[table].filter((row) => filters.every((matches) => matches(row)));
      if (patch) rows.forEach((row) => { Object.assign(row, patch); if (feedbackFollows) row.feedback_on = row.is_on; });
      const data = rows.map((row) => ({ ...row }));
      return { data: single ? data[0] || null : data, error: null };
    };
    const query = {
      select: () => query,
      order: () => query,
      limit: () => query,
      update: (value) => { patch = value; return query; },
      eq: (key, value) => { filters.push((row) => row[key] === value); return query; },
      is: (key, value) => { filters.push((row) => row[key] === value); return query; },
      in: (key, values) => { filters.push((row) => values.includes(row[key])); return query; },
      maybeSingle: async () => run(true),
      insert: async (row) => {
        if (failLogs) return { error: { message: 'log refused' } };
        db[table].push(...[row].flat().map((item) => ({ deleted_at: null, ...item })));
        return { error: null };
      },
      then: (resolve, reject) => Promise.resolve(run(false)).then(resolve, reject),
    };
    return query;
  };
  return { db, from };
}

const send = (admin, text, date = NOW / 1000, assistant = null) => runTelegramLightCommand({
  admin, userId: OWNER, assistant, message: { text, date }, now: NOW, feedback: { attempts: 1, delayMs: 0 },
});
const find = (admin, id) => admin.db.devices.find((device) => device.id === id);

test('switches one device, logs it and confirms from feedback', async () => {
  const admin = fakeAdmin();
  assert.match(await send(admin, 'turn on Bedroom Light'), /now ON \(confirmed/);
  assert.equal(find(admin, 'a').is_on, true);
  assert.deepEqual(admin.db.activity_logs, [{ deleted_at: null, user_id: OWNER, device_id: 'a', device_name: 'Light', action: 'turned ON', triggered_by: 'Telegram' }]);
  assert.match(await send(admin, '/on Light'), /already set to ON/);
});

test('does not claim success without feedback or when the board is offline', async () => {
  assert.match(await send(fakeAdmin({ feedbackFollows: false }), '/on Light'), /No feedback confirmation/);
  assert.match(await send(fakeAdmin({ online: false }), '/on Light'), /looks offline/);
});

test('never touches trashed devices or another account', async () => {
  const admin = fakeAdmin();
  assert.match(await send(admin, '/on Old Lamp'), /could not find/);
  assert.match(await send(admin, '/on Heater'), /could not find/);
  assert.match(await send(admin, '/on all'), /sent to 1 device: Light\./);
  assert.equal(find(admin, 'trash').is_on, false);
  assert.equal(find(admin, 'x').is_on, false);
  assert.doesNotMatch(await send(admin, '/devices'), /Old Lamp|Heater/);
});

test('does not run a delayed or undated command', async () => {
  const admin = fakeAdmin();
  assert.match(await send(admin, '/on Light', NOW / 1000 - 600), /arrived late/);
  assert.match(await send(admin, '/on Light', null), /arrived late/);
  assert.equal(find(admin, 'a').is_on, false);
});

test('a failed activity log does not fail the command', async () => {
  const admin = fakeAdmin({ failLogs: true });
  assert.match(await send(admin, '/off Fan'), /now OFF/);
});

test('matches Telugu and Hindi device names', () => {
  const named = [{ id: 't', name: 'లైట్', board_id: 'bed', is_on: false }, { id: 'h', name: 'पंखा', board_id: 'bed', is_on: false }];
  assert.equal(parseTelegramLightCommand('/on లైట్', named, boards).device.id, 't');
  assert.equal(parseTelegramLightCommand('/on पंखा', named, boards).device.id, 'h');
});

const plan = (value) => async () => value;
const ask = (admin, text, value) => send(admin, text, NOW / 1000, plan(value));

test('assistant switches several devices and rejects invented or foreign ids', async () => {
  const admin = fakeAdmin();
  assert.match(await ask(admin, 'good night', { type: 'switch', switches: [{ id: 'a', on: true }, { id: 'b', on: false }] }), /ON command sent to 1 device: Light\.\nOFF command sent to 1 device: Fan/);
  assert.match(await ask(admin, 'heat it', { type: 'switch', switches: [{ id: 'x', on: true }] }), /changed nothing/);
  assert.match(await ask(admin, 'old one', { type: 'switch', switches: [{ id: 'b', on: true }, { id: 'trash', on: true }] }), /changed nothing/);
  assert.equal(find(admin, 'x').is_on, false);
  assert.equal(find(admin, 'b').is_on, false);
});

test('assistant alarms use the owner time zone and refuse past or duplicate times', async () => {
  const admin = fakeAdmin();
  const alarm = (at) => ({ type: 'alarm', ids: ['a'], on: true, at });
  assert.match(await ask(admin, 'at 6', alarm('2026-12-25T18:00')), /Saved: Light will turn ON once on 2026-12-25 at 18:00/);
  assert.equal(admin.db.alarms[0].trigger_at, '2026-12-25T12:30:00.000Z');
  assert.match(await ask(admin, 'again', alarm('2026-12-25T18:00')), /already has a timer/);
  assert.match(await ask(admin, 'past', alarm('2026-12-25T09:00')), /already passed/);
  assert.equal(admin.db.alarms.length, 1);
});

test('assistant schedules are checked before saving', async () => {
  const admin = fakeAdmin();
  const daily = { type: 'schedule', ids: ['b'], on: false, time: '23:00', days: [1, 2, 3, 4, 5] };
  assert.match(await ask(admin, 'weekdays', daily), /Fan will turn OFF Mon, Tue, Wed, Thu, Fri at 23:00/);
  assert.match(await ask(admin, 'bad', { ...daily, time: '25:00' }), /changed nothing/);
  assert.match(await ask(admin, 'overlap', { ...daily, on: true, days: [5] }), /already has a timer/);
  assert.equal(admin.db.schedules.length, 1);
});

test('exact commands never call the assistant, and an outage is explained', async () => {
  const fail = async () => { throw new Error('down'); };
  assert.match(await send(fakeAdmin(), 'turn on Light', NOW / 1000, fail), /now ON/);
  assert.match(await send(fakeAdmin(), 'is anything on?', NOW / 1000, fail), /not available right now/);
});

test('uses the Google key first, then OpenRouter', () => {
  assert.equal(assistantConfig({}), null);
  assert.equal(assistantConfig({ OPENROUTER_API_KEY: 'o' }).model, 'google/gemini-3.5-flash-lite');
  const google = assistantConfig({ GEMINI_API_KEY: ' g ', OPENROUTER_API_KEY: 'o', TELEGRAM_AI_MODEL: 'google/gemini-3.8-flash' });
  assert.deepEqual([google.apiKey, google.model, new URL(google.url).hostname], ['g', 'gemini-3.8-flash', 'generativelanguage.googleapis.com']);
});

test('retries once when Gemini is busy', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return calls === 1 ? new Response('busy', { status: 503 })
      : Response.json({ choices: [{ message: { content: '{"type":"answer","text":"hi"}' } }] });
  };
  assert.deepEqual(await askGemini({ text: 'hi', home: {}, apiKey: 'k', model: 'm', url: 'https://example.com', fetchImpl }), { type: 'answer', text: 'hi' });
  assert.equal(calls, 2);
});

test('off-topic, unlabelled, code and link answers get the fixed reply', async () => {
  const admin = fakeAdmin();
  const fixed = /^I can only help with your VikaTech home/;
  assert.match(await ask(admin, 'capital of France?', { type: 'off_topic', text: 'Paris' }), fixed);
  assert.match(await ask(admin, 'capital of France?', { type: 'answer', text: 'Paris' }), fixed);
  assert.match(await ask(admin, 'code', { type: 'answer', topic: 'home', text: '```print(1)```' }), fixed);
  assert.match(await ask(admin, 'link', { type: 'answer', topic: 'home', text: 'see https://example.com' }), fixed);
  assert.equal(await ask(admin, 'what is on?', { type: 'answer', topic: 'home', text: 'The fan is on.' }), 'The fan is on.');
  assert.equal(find(admin, 'a').is_on, false);
});
