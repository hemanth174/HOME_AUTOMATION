const DEFAULT_DUPLICATE_WINDOW_MS = 8000;

const FEEDBACK_SOURCE_PATTERN = /\b(feedback|physical|switch|gpio|input)\b/i;
const DEVICE_SOURCE_PATTERN = /\b(esp32|hardware|device agent)\b/i;
const COMMAND_SOURCE_PATTERN = /\b(manual|dashboard|voice|preset|schedule|alarm|automation|api)\b/i;

function stateOf(log) {
  const action = String(log?.action || '').toLowerCase();
  if (/\b(off|deactivate|disabled)\b/.test(action)) return 'off';
  if (/\b(on|activate|enabled)\b/.test(action)) return 'on';
  return null;
}

function targetOf(log) {
  if (log?.device_id) return `device:${String(log.device_id)}`;

  const name = String(log?.device_name || '').trim().toLowerCase();
  if (!name || /^(device|unknown)$/.test(name)) return null;
  return `name:${name}`;
}

export function isFeedbackActivityLog(log) {
  const source = String(log?.triggered_by || '');
  if (FEEDBACK_SOURCE_PATTERN.test(source)) return true;
  return DEVICE_SOURCE_PATTERN.test(source) && !COMMAND_SOURCE_PATTERN.test(source);
}

function sourcePriority(log) {
  if (isFeedbackActivityLog(log)) return 0;
  if (COMMAND_SOURCE_PATTERN.test(String(log?.triggered_by || ''))) return 2;
  return 1;
}

/**
 * The ESP32 can report the same physical transition shortly after the command
 * that caused it. Keep one visible activity row, preferring the command source
 * over the later feedback acknowledgement.
 */
export function dedupeActivityLogs(logs, windowMs = DEFAULT_DUPLICATE_WINDOW_MS) {
  const ordered = (Array.isArray(logs) ? logs : [])
    .filter(Boolean)
    .slice()
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const kept = [];

  for (const log of ordered) {
    const state = stateOf(log);
    const target = targetOf(log);
    const timestamp = new Date(log.created_at).getTime();
    if (!state || !target || !Number.isFinite(timestamp)) {
      kept.push(log);
      continue;
    }

    // Rows arrive newest-first, so only the last few can be inside the window.
    // Three windows covers rows that were replaced by an older command row.
    let duplicateIndex = -1;
    for (let index = kept.length - 1; index >= 0; index -= 1) {
      const existing = kept[index];
      const existingTimestamp = new Date(existing.created_at).getTime();
      if (!Number.isFinite(existingTimestamp)) continue;
      if (existingTimestamp - timestamp > windowMs * 3) break;
      if (Math.abs(existingTimestamp - timestamp) <= windowMs &&
          stateOf(existing) === state && targetOf(existing) === target) duplicateIndex = index;
    }

    if (duplicateIndex < 0) {
      kept.push(log);
      continue;
    }

    // The list is newest-first. Replace a feedback row only when an older
    // authoritative command row is found while scanning the same transition.
    if (sourcePriority(log) > sourcePriority(kept[duplicateIndex])) {
      kept[duplicateIndex] = log;
    }
  }

  return kept.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export function activityState(log) {
  const action = String(log?.action || '').toLowerCase();
  return action.includes('on') || action.includes('activate') ? 'on' : 'off';
}

export function activitySource(triggeredBy) {
  if (!triggeredBy) return 'Manual';
  const lower = triggeredBy.toLowerCase();
  if (lower.includes('manual') || lower.includes('web dashboard') || lower.includes('override')) return 'Manual';
  if (lower.includes('schedule')) return 'Schedule';
  if (lower.includes('alarm')) return 'Alarm';
  if (lower.includes('preset')) return 'Preset';
  if (lower.includes('voice') || lower.includes('alexa') || lower.includes('google')) return 'Voice';
  if (lower.includes('testing')) return 'Testing';
  return triggeredBy;
}
