import { activityLogReportEmail } from './emailTemplates.js';
import { createActivityLogCsv, createActivityLogReportPdf, formatDay } from './activityLogReportPdf.js';

const PAGE = 1000;

async function loadLogs(admin, reportId) {
  const logs = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin.from('activity_logs')
      .select('id,created_at,device_id,device_name,action,triggered_by')
      .eq('report_id', reportId).order('created_at').order('id').range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not read logs: ${error.message}`);
    logs.push(...(data || []));
    if ((data || []).length < PAGE) return logs;
  }
}

async function loadRooms(admin, userId) {
  const { data, error } = await admin.from('devices').select('id,boards(name)').eq('user_id', userId);
  if (error) return new Map(); // Room names are a nicety; never hold the report for them.
  return new Map((data || []).map((device) => [device.id, device.boards?.name || '']));
}

/**
 * Emails every finished 14-day period, then deletes what was emailed.
 * The database refuses to delete a log whose report is not marked "sent", so a
 * mail failure only means the report is tried again later.
 */
export async function runActivityLogReports({ admin, sendMail, budgetMs = 40_000, clock = Date.now }) {
  const startedAt = clock();
  const stats = { sent: 0, failed: 0, purged: 0, errors: [] };
  while (clock() - startedAt < budgetMs) {
    // One at a time, so a time-out can never leave a batch half finished.
    const { data: reports, error } = await admin.rpc('claim_activity_log_reports', { p_limit: 1 });
    if (error) { stats.errors.push(`Could not look for due reports: ${error.message}`); break; }
    const report = reports?.[0];
    if (!report) break;
    let accepted = false;
    try {
      const { data: account, error: accountError } = await admin.auth.admin.getUserById(report.user_id);
      const to = account?.user?.email;
      if (accountError || !to) throw new Error(accountError?.message || 'Account email is missing');
      const [logs, rooms] = await Promise.all([loadLogs(admin, report.id), loadRooms(admin, report.user_id)]);
      const period = { periodStart: report.period_start, periodEnd: report.period_end, timeZone: report.time_zone };
      if (logs.length) {
        const { pdf, filename, summary } = await createActivityLogReportPdf({ logs, rooms, ...period });
        await sendMail({
          to,
          ...activityLogReportEmail({
            start: formatDay(report.period_start), end: formatDay(report.period_end),
            events: summary.entries.length, topDevice: summary.devices[0]?.label,
          }),
          attachments: [
            { filename, content: Buffer.from(pdf.output('arraybuffer')), contentType: 'application/pdf' },
            { filename: filename.replace(/pdf$/, 'csv'), content: createActivityLogCsv(logs, { rooms, timeZone: report.time_zone }), contentType: 'text/csv; charset=utf-8' },
          ],
        });
      }
      accepted = true;
      const { error: saveError } = await admin.from('activity_log_reports')
        .update({ status: 'sent', sent_at: new Date(clock()).toISOString(), log_count: logs.length, error: null }).eq('id', report.id);
      if (saveError) throw new Error(`Email sent but not recorded: ${saveError.message}`);
      stats.sent += 1;
    } catch (caught) {
      stats.failed += 1;
      stats.errors.push(`Report ${report.id}: ${caught.message}`);
      // After the mail server accepted it, leave the claim to expire instead of
      // sending a duplicate on the next run.
      if (!accepted) {
        await admin.from('activity_log_reports')
          .update({ status: 'failed', error: String(caught.message).slice(0, 500) }).eq('id', report.id);
      }
    }
  }
  const { data: purged, error: purgeError } = await admin.rpc('purge_reported_activity_logs');
  if (purgeError) stats.errors.push(`Could not delete emailed logs: ${purgeError.message}`);
  else stats.purged = purged || 0;
  return stats;
}
