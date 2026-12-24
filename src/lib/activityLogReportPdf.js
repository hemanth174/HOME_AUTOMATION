import { activitySource, activityState, dedupeActivityLogs } from './activityLogUtils.js';

const DEEP = [7, 61, 43];
const BRAND = [8, 118, 75];
const MINT = [121, 232, 175];
const INK = [23, 36, 29];
const MUTED = [94, 104, 114];
const LINE = [220, 229, 223];
const FAINT = [243, 246, 244];
const WHITE = [255, 255, 255];
const LEFT = 16;

// The built-in PDF fonts only cover Latin letters. A name in Telugu or Hindi
// gets a neutral label here; the CSV attachment always has the original name.
export function pdfText(value, fallback = 'Named in the CSV file') {
  const text = String(value ?? '').normalize('NFC')
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7e\xa1-\xff]/g, '').replace(/\s+/g, ' ').trim();
  return /[A-Za-z0-9\xc0-\xff]/.test(text) ? text : fallback;
}

function formatters(timeZone) {
  const make = (options) => new Intl.DateTimeFormat('en-GB', { timeZone, ...options });
  const key = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const hour = make({ hour: '2-digit', hourCycle: 'h23' });
  const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return {
    dayKey: (date) => key.format(date),
    hour: (date) => Number(hour.format(date)),
    time: (date) => time.format(date).replace(/\u202f/g, ' '),
  };
}

// Calendar dates are formatted in UTC so "2026-12-08" never shifts by a day.
export function formatDay(dateKey, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(new Date(`${dateKey}T00:00:00Z`));
}

function daysBetween(start, end) {
  const days = [];
  for (let day = new Date(`${start}T00:00:00Z`); days.length < 62; day.setUTCDate(day.getUTCDate() + 1)) {
    const value = day.toISOString().slice(0, 10);
    days.push(value);
    if (value >= end) break;
  }
  return days;
}

function ranked(counts) {
  return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function summarizeActivity(logs, { periodStart, periodEnd, timeZone = 'Asia/Kolkata' }) {
  const format = formatters(timeZone);
  // One switch can be logged twice: the command and the board's confirmation.
  // Show it once, the same way the Logs page does.
  const entries = dedupeActivityLogs(logs);
  const perDay = new Map(daysBetween(periodStart, periodEnd).map((day) => [day, 0]));
  const devices = new Map();
  const sources = new Map();
  const hours = Array(24).fill(0);
  let on = 0;
  for (const log of entries) {
    const date = new Date(log.created_at);
    const day = format.dayKey(date);
    perDay.set(day, (perDay.get(day) || 0) + 1);
    hours[format.hour(date)] += 1;
    const device = log.device_name || 'Device';
    devices.set(device, (devices.get(device) || 0) + 1);
    const source = activitySource(log.triggered_by);
    sources.set(source, (sources.get(source) || 0) + 1);
    if (activityState(log) === 'on') on += 1;
  }
  const days = [...perDay].map(([day, count]) => ({ day, count })).sort((a, b) => a.day.localeCompare(b.day));
  const busiest = days.reduce((best, item) => (item.count > (best?.count || 0) ? item : best), null);
  return { entries, days, devices: ranked(devices), sources: ranked(sources), hours, on, off: entries.length - on, busiest, format };
}

export function createActivityLogCsv(logs, { rooms = new Map(), timeZone = 'Asia/Kolkata' } = {}) {
  const format = formatters(timeZone);
  const cell = (value) => {
    let text = String(value ?? '');
    // Stops spreadsheet apps from running a device name as a formula.
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows = [...logs].sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).map((log) => {
    const date = new Date(log.created_at);
    return [format.dayKey(date), format.time(date), rooms.get(log.device_id) || '', log.device_name, log.action, log.triggered_by, date.toISOString()];
  });
  const head = ['Date', 'Time', 'Room', 'Device', 'Action', 'Triggered by', 'UTC time'];
  return `\ufeff${[head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

export async function createActivityLogReportPdf({
  logs, periodStart, periodEnd, timeZone = 'Asia/Kolkata', rooms = new Map(),
}) {
  const [jspdfModule, autoTableModule] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const JsPDF = jspdfModule.jsPDF || jspdfModule.default?.jsPDF || jspdfModule.default;
  const autoTable = autoTableModule.autoTable || autoTableModule.default;
  const pdf = new JsPDF({ unit: 'mm', format: 'a4', compress: true });
  const width = pdf.internal.pageSize.getWidth();
  const height = pdf.internal.pageSize.getHeight();
  const right = width - LEFT;
  const inner = right - LEFT;
  const data = summarizeActivity(logs, { periodStart, periodEnd, timeZone });
  const period = `${formatDay(periodStart, { day: 'numeric', month: 'short' })} - ${formatDay(periodEnd)}`;

  const type = (size, style = 'normal', color = INK) => {
    pdf.setFont('helvetica', style); pdf.setFontSize(size); pdf.setTextColor(...color);
  };
  const fit = (text, max) => {
    if (pdf.getTextWidth(text) <= max) return text;
    let short = text;
    while (short.length > 1 && pdf.getTextWidth(`${short}...`) > max) short = short.slice(0, -1);
    return `${short.trimEnd()}...`;
  };

  pdf.setProperties({ title: `VikaTech activity report, ${period}`, subject: 'Home activity history', author: 'VikaTech' });

  // Cover band
  pdf.setFillColor(...DEEP); pdf.rect(0, 0, width, 64, 'F');
  type(13, 'bold', WHITE); pdf.text('Vika', LEFT, 17);
  const brandWidth = pdf.getTextWidth('Vika');
  pdf.setTextColor(...MINT); pdf.text('Tech', LEFT + brandWidth, 17);
  type(26, 'bold', WHITE); pdf.text('Home activity report', LEFT, 39);
  type(12, 'normal', MINT); pdf.text(period, LEFT, 49);
  type(8.5, 'normal', [190, 212, 200]);
  pdf.text(`Times shown in ${timeZone.replace(/_/g, ' ')}`, LEFT, 56);

  // Key figures
  const figures = [
    [data.entries.length.toLocaleString('en-IN'), 'switch events'],
    [`${data.on.toLocaleString('en-IN')} / ${data.off.toLocaleString('en-IN')}`, 'turned on / off'],
    [data.busiest ? formatDay(data.busiest.day, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '') : '-', 'busiest day'],
    [String(data.devices.length), data.devices.length === 1 ? 'device used' : 'devices used'],
  ];
  const column = inner / figures.length;
  figures.forEach(([value, label], index) => {
    const x = LEFT + index * column;
    type(15, 'bold', INK); pdf.text(fit(value, column - 6), x, 79);
    type(8.5, 'normal', MUTED); pdf.text(label, x, 85);
  });
  pdf.setDrawColor(...LINE); pdf.setLineWidth(0.3); pdf.line(LEFT, 92, right, 92);

  // Activity per day
  type(11, 'bold'); pdf.text('Activity each day', LEFT, 102);
  const chartBase = 146;
  const chartHeight = 34;
  const highest = Math.max(1, ...data.days.map((item) => item.count));
  const step = inner / data.days.length;
  const barWidth = Math.min(9, step * 0.68);
  data.days.forEach((item, index) => {
    const center = LEFT + step * (index + 0.5);
    const bar = (item.count / highest) * chartHeight;
    const strongest = item.day === data.busiest?.day;
    if (item.count) {
      pdf.setFillColor(...(strongest ? BRAND : [150, 200, 174]));
      pdf.rect(center - barWidth / 2, chartBase - bar, barWidth, bar, 'F');
    }
    type(7.5, strongest ? 'bold' : 'normal', strongest ? BRAND : MUTED);
    pdf.text(String(item.count), center, chartBase - bar - 1.8, { align: 'center' });
    type(7.5, 'normal', INK);
    pdf.text(formatDay(item.day, { day: 'numeric' }), center, chartBase + 4.6, { align: 'center' });
    type(6.5, 'normal', MUTED);
    pdf.text(formatDay(item.day, { weekday: 'short' }), center, chartBase + 8.2, { align: 'center' });
  });
  pdf.setDrawColor(...LINE); pdf.line(LEFT, chartBase, right, chartBase);

  // Rankings
  const bars = (title, items, x, columnWidth) => {
    type(11, 'bold'); pdf.text(title, x, 168);
    const top = Math.max(1, items[0]?.count || 1);
    items.slice(0, 5).forEach((item, index) => {
      const y = 176 + index * 9.4;
      type(8.5, 'bold', INK); pdf.text(String(item.count), x + columnWidth, y, { align: 'right' });
      type(8.5, 'normal', INK); pdf.text(fit(pdfText(item.label), columnWidth - 14), x, y);
      pdf.setFillColor(...FAINT); pdf.rect(x, y + 1.9, columnWidth, 1.8, 'F');
      pdf.setFillColor(...BRAND); pdf.rect(x, y + 1.9, Math.max(1, (item.count / top) * columnWidth), 1.8, 'F');
    });
  };
  const half = (inner - 12) / 2;
  bars('Most used devices', data.devices, LEFT, half);
  bars('How they were switched', data.sources, LEFT + half + 12, half);

  // Hours of the day
  type(11, 'bold'); pdf.text('Busy hours', LEFT, 234);
  const busiestHour = Math.max(1, ...data.hours);
  const hourWidth = inner / 24;
  data.hours.forEach((count, hour) => {
    const strength = count / busiestHour;
    pdf.setFillColor(...FAINT.map((channel, index) => Math.round(channel + (BRAND[index] - channel) * strength)));
    pdf.rect(LEFT + hour * hourWidth, 239, hourWidth - 0.8, 10, 'F');
    if (count) {
      type(6.5, 'bold', strength > 0.5 ? WHITE : INK);
      pdf.text(String(count), LEFT + hour * hourWidth + (hourWidth - 0.8) / 2, 245, { align: 'center' });
    }
    if (hour % 3 === 0) {
      type(7, 'normal', MUTED);
      pdf.text(`${hour % 12 || 12} ${hour < 12 ? 'am' : 'pm'}`, LEFT + hour * hourWidth, 253.5);
    }
  });

  type(8.5, 'normal', MUTED);
  pdf.text(pdf.splitTextToSize(
    'These records are removed from VikaTech 14 days after they were made. Keep this email if you want a permanent copy. The full list follows, and the attached CSV file has every raw record.',
    inner), LEFT, 264);

  // Full list, grouped by day
  const byDay = new Map();
  for (const log of [...data.entries].reverse()) {
    const day = data.format.dayKey(new Date(log.created_at));
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(log);
  }
  const body = [];
  for (const [day, entries] of byDay) {
    body.push([{
      content: `${formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}   (${entries.length})`,
      colSpan: 5, styles: { fillColor: WHITE, textColor: BRAND, fontStyle: 'bold', fontSize: 9.5, cellPadding: { top: 5, bottom: 2, left: 0, right: 2 } },
    }]);
    entries.forEach((log) => body.push([
      data.format.time(new Date(log.created_at)), pdfText(log.device_name || 'Device'), pdfText(rooms.get(log.device_id), '-'),
      activityState(log) === 'on' ? 'On' : 'Off', pdfText(activitySource(log.triggered_by), '-'),
    ]));
  }
  pdf.addPage();
  type(16, 'bold'); pdf.text('Every event', LEFT, 24);
  autoTable(pdf, {
    startY: 29, head: [['Time', 'Device', 'Room', 'State', 'Switched by']], body,
    theme: 'plain', showHead: 'everyPage', rowPageBreak: 'avoid', margin: { left: LEFT, right: LEFT, top: 18, bottom: 20 },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 1.7, bottom: 1.7, left: 2, right: 2 }, textColor: INK, lineColor: LINE, overflow: 'linebreak' },
    headStyles: { fillColor: DEEP, textColor: WHITE, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 27 }, 2: { cellWidth: 42 }, 3: { cellWidth: 16 }, 4: { cellWidth: 34 } },
    didParseCell: ({ section, cell, row, column: col }) => {
      if (section !== 'body') return;
      if (row.raw.length === 5) cell.styles.lineWidth = { bottom: 0.15 };
      if (col.index === 3 && cell.raw === 'On') { cell.styles.textColor = BRAND; cell.styles.fontStyle = 'bold'; }
    },
  });

  const pages = pdf.internal.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page);
    type(7.5, 'normal', MUTED);
    pdf.text(`VikaTech activity report, ${period}`, LEFT, height - 9);
    pdf.text(`Page ${page} of ${pages}`, right, height - 9, { align: 'right' });
  }
  return { pdf, filename: `vikatech-activity-${periodStart}-to-${periodEnd}.pdf`, summary: data };
}
