import test from 'node:test';
import assert from 'node:assert/strict';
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
    activity_logs: [],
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
      update: (value) => { patch = value; return query; },
      eq: (key, value) => { filters.push((row) => row[key] === value); return query; },
      is: (key, value) => { filters.push((row) => row[key] === value); return query; },
      in: (key, values) => { filters.push((row) => values.includes(row[key])); return query; },
      maybeSingle: async () => run(true),
      insert: async (row) => {
        if (failLogs) return { error: { message: 'log refused' } };
        db[table].push(row);
        return { error: null };
      },
      then: (resolve, reject) => Promise.resolve(run(false)).then(resolve, reject),
    };
    return query;
  };
  return { db, from };
}

const send = (admin, text, date = NOW / 1000) => runTelegramLightCommand({
  admin, userId: OWNER, message: { text, date }, now: NOW, feedback: { attempts: 1, delayMs: 0 },
});
const find = (admin, id) => admin.db.devices.find((device) => device.id === id);

test('switches one device, logs it and confirms from feedback', async () => {
  const admin = fakeAdmin();
  assert.match(await send(admin, 'turn on Bedroom Light'), /now ON \(confirmed/);
  assert.equal(find(admin, 'a').is_on, true);
  assert.deepEqual(admin.db.activity_logs, [{ user_id: OWNER, device_id: 'a', device_name: 'Light', action: 'turned ON', triggered_by: 'Telegram' }]);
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
  assert.match(await send(admin, '/on all'), /sent to 1 device\./);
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
