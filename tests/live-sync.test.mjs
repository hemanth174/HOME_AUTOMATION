import test from 'node:test';
import assert from 'node:assert/strict';
import { createResync, mergeLiveDevice, upsertById, USER_SYNC_EVENT } from '../src/lib/liveSync.js';

test('an older echo cannot undo a newer tap, but a real change still applies', () => {
  const now = Date.parse('2026-12-24T10:00:02Z');
  const current = { id: 1, is_on: false, _optimisticAt: now - 1000, _sentAt: '2026-12-24T10:00:01.000Z' };
  const echo = { id: 1, is_on: true, feedback_on: true, last_changed: '2026-12-24T10:00:00.200Z' };
  assert.equal(mergeLiveDevice(current, echo, now).is_on, false);
  assert.equal(mergeLiveDevice(current, echo, now).feedback_on, true);
  assert.equal(mergeLiveDevice(current, { ...echo, last_changed: '2026-12-24T10:00:01.900Z' }, now).is_on, true);
  assert.equal(mergeLiveDevice(current, echo, now + 10_000).is_on, true);
});

test('a repeated insert updates the row instead of duplicating it', () => {
  assert.deepEqual(upsertById([{ id: 1, name: 'a' }], { id: 1, name: 'b' }), [{ id: 1, name: 'b' }]);
  assert.equal(upsertById([{ id: 1 }], { id: 2 }).length, 2);
});

test('reconnect, refresh signal and returning to the page all reload the data', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  let runs = 0;
  const live = createResync(() => { runs += 1; }, { win, doc });
  live.request();
  assert.equal(runs, 1);
  win.dispatchEvent(new Event('online')); live.request();
  assert.equal(runs, 1);
  t.mock.timers.tick(1000);
  assert.equal(runs, 2);
  t.mock.timers.tick(2000);
  win.dispatchEvent(new Event(USER_SYNC_EVENT));
  assert.equal(runs, 3);
  doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(60_000);
  doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(runs, 4);
  live.stop(); t.mock.timers.tick(5000); win.dispatchEvent(new Event('online'));
  assert.equal(runs, 4);
});

test('activity logs wait for the connection and are saved once with their original time', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const { recordActivity, flushActivity } = await import('../src/lib/activityLogger.js');
  let online = false;
  const saved = new Map();
  const supabase = { from: () => ({ upsert: async (rows) => {
    if (!online) return { error: { message: 'TypeError: Failed to fetch', code: '' } };
    if (rows[0].device_id === 'gone') return { error: { message: 'missing device', code: '23503' } };
    rows.forEach((row) => saved.set(row.id, row));
    return { error: null };
  } }) };
  const first = await recordActivity(supabase, { user_id: 'u1', device_id: 'd1', action: 'turned ON' });
  assert.equal(first.queued, true);
  await recordActivity(supabase, { user_id: 'u1', device_id: 'gone', action: 'turned ON' });
  await recordActivity(supabase, { user_id: 'someone-else', device_id: 'd2', action: 'turned ON' });
  assert.equal(await flushActivity(supabase, 'u1'), 0);
  online = true;
  assert.equal(await flushActivity(supabase, 'u1'), 2);
  assert.equal(await flushActivity(supabase, 'u1'), 0);
  assert.equal(saved.size, 1);
  assert.equal([...saved.values()][0].created_at, first.rows[0].created_at);
  assert.equal(JSON.parse(store.get('vikatech_pending_activity')).length, 1);
});
