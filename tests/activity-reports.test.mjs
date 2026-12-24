import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runActivityLogReports } from '../src/lib/activityLogReports.js';
import { createActivityLogCsv, createActivityLogReportPdf, pdfText, summarizeActivity } from '../src/lib/activityLogReportPdf.js';
import { dedupeActivityLogs } from '../src/lib/activityLogUtils.js';

const log = (id, created_at, extra = {}) => ({
  id, created_at, device_id: 'd1', device_name: 'Hall light', action: 'turned ON', triggered_by: 'Manual Web Dashboard', ...extra,
});

function fakeAdmin(logs, { failSave = false } = {}) {
  const state = { claims: 1, updates: [], purges: 0 };
  const admin = {
    state,
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'owner@example.com' } } }) } },
    rpc: async (name) => {
      if (name === 'purge_reported_activity_logs') { state.purges += 1; return { data: 3 }; }
      if (!state.claims) return { data: [] };
      state.claims -= 1;
      return { data: [{ id: 'r1', user_id: 'u1', period_start: '2026-12-08', period_end: '2026-12-21', time_zone: 'Asia/Kolkata', log_count: logs.length }] };
    },
    from: (table) => {
      let range = [0, 999];
      const query = {
        select: () => query, order: () => query,
        range: (a, b) => { range = [a, b]; return query; },
        update: (value) => { state.updates.push(value); return { eq: async () => ({ error: failSave ? { message: 'down' } : null }) }; },
        eq: () => query,
        then: (done) => done(table === 'activity_logs'
          ? { data: logs.slice(range[0], range[1] + 1) }
          : { data: [{ id: 'd1', boards: { name: 'Hall' } }] }),
      };
      return query;
    },
  };
  return admin;
}

test('a finished period is emailed with a PDF and every raw record, then marked sent', async () => {
  const start = Date.parse('2026-12-08T00:00:00Z');
  const logs = Array.from({ length: 2300 }, (_, index) => log(index, new Date(start + index * 60_000).toISOString()));
  const admin = fakeAdmin(logs);
  const mails = [];
  const stats = await runActivityLogReports({ admin, sendMail: async (mail) => { mails.push(mail); } });
  assert.deepEqual([stats.sent, stats.failed, stats.purged], [1, 0, 3]);
  assert.equal(mails[0].to, 'owner@example.com');
  const [pdf, csv] = mails[0].attachments;
  assert.equal(pdf.content.subarray(0, 5).toString(), '%PDF-');
  assert.equal(csv.content.trim().split('\r\n').length, 2301);
  assert.equal(admin.state.updates.at(-1).status, 'sent');
});

test('a mail failure never marks the logs as sent', async () => {
  const admin = fakeAdmin([log(1, '2026-12-08T10:00:00Z')]);
  const stats = await runActivityLogReports({ admin, sendMail: async () => { throw new Error('mail server down'); } });
  assert.equal(stats.sent, 0);
  assert.deepEqual(admin.state.updates.map((item) => item.status), ['failed']);
});

test('an email that was accepted but not recorded is not marked for an immediate resend', async () => {
  const admin = fakeAdmin([log(1, '2026-12-08T10:00:00Z')], { failSave: true });
  const stats = await runActivityLogReports({ admin, sendMail: async () => {} });
  assert.equal(stats.failed, 1);
  assert.deepEqual(admin.state.updates.map((item) => item.status), ['sent']);
});

test('the summary uses the home time zone and hides board confirmations', () => {
  const summary = summarizeActivity([
    log(1, '2026-12-08T19:00:00Z'), // 9 Dec, 00:30 in India
    log(2, '2026-12-08T19:00:03Z', { triggered_by: 'ESP32 feedback' }),
    log(3, '2026-12-10T05:00:00Z', { action: 'turned OFF', triggered_by: 'Schedule' }),
  ], { periodStart: '2026-12-08', periodEnd: '2026-12-21' });
  assert.equal(summary.days.length, 14);
  assert.equal(summary.days.find((day) => day.day === '2026-12-09').count, 1);
  assert.deepEqual([summary.entries.length, summary.on, summary.off, summary.hours[0]], [2, 1, 1, 1]);
});

test('names the PDF font cannot draw stay complete in the CSV', async () => {
  const logs = [log(1, '2026-12-08T10:00:00Z', { device_name: 'హాల్ లైట్' }), log(2, '2026-12-08T11:00:00Z', { device_name: '=HYPERLINK("x")' })];
  assert.equal(pdfText('హాల్ లైట్'), 'Named in the CSV file');
  const csv = createActivityLogCsv(logs);
  assert.match(csv, /హాల్ లైట్/);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  const { pdf } = await createActivityLogReportPdf({ logs, periodStart: '2026-12-08', periodEnd: '2026-12-21' });
  assert.equal(pdf.internal.getNumberOfPages(), 2);
});

test('duplicate matching never keeps two identical events', () => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const sources = ['Manual Web Dashboard', 'ESP32 feedback', 'Schedule', 'Unknown'];
  const rows = Array.from({ length: 600 }, (_, id) => log(id, new Date(1e12 + Math.floor(random() * 900) * 1000).toISOString(), {
    device_id: `d${Math.floor(random() * 3)}`, action: random() > 0.5 ? 'turned ON' : 'turned OFF', triggered_by: sources[Math.floor(random() * 4)],
  }));
  const result = dedupeActivityLogs(rows);
  for (const [index, row] of result.entries()) {
    const twin = result.findIndex((other, at) => at !== index && other.device_id === row.device_id && other.action === row.action
      && Math.abs(new Date(other.created_at) - new Date(row.created_at)) === 0);
    assert.equal(twin, -1);
  }
});

test('the database only allows deletion after the report was sent', async () => {
  const sql = await readFile(new URL('../supabase/activity_log_retention.sql', import.meta.url), 'utf8');
  assert.match(sql, /before delete on public\.activity_logs/);
  assert.match(sql, /r\.status = 'sent'/);
  assert.match(sql, /interval '14 days'/);
});
