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

    const duplicateIndex = kept.findIndex((existing) => {
      if (stateOf(existing) !== state || targetOf(existing) !== target) return false;
      const existingTimestamp = new Date(existing.created_at).getTime();
      return Number.isFinite(existingTimestamp) && Math.abs(existingTimestamp - timestamp) <= windowMs;
    });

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
