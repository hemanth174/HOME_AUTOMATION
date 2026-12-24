// Saves activity logs. If the connection drops, the entry waits in this browser
// and is saved later with its original time.
const KEY = 'vikatech_pending_activity';
const MAX_WAITING = 500;

const read = () => {
  try { const rows = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(rows) ? rows : []; } catch { return []; }
};
const write = (rows) => {
  try {
    if (rows.length) localStorage.setItem(KEY, JSON.stringify(rows.slice(-MAX_WAITING)));
    else localStorage.removeItem(KEY);
  } catch {}
};

// A database error has a code; a dropped connection does not.
const isConnectionError = (error) => Boolean(error) && !error.code;

// The ID is chosen here, so saving the same entry twice cannot duplicate it.
const save = (supabase, rows) => supabase.from('activity_logs')
  .upsert(rows, { onConflict: 'id', ignoreDuplicates: true });

export async function recordActivity(supabase, input) {
  const rows = (Array.isArray(input) ? input : [input]).map((row) => ({
    id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row,
  }));
  if (!rows.length) return { rows, error: null, queued: false };
  let error;
  try { ({ error } = await save(supabase, rows)); } catch (caught) { error = caught; }
  const queued = isConnectionError(error);
  if (queued) write([...read(), ...rows]);
  return { rows, error: queued ? null : error, queued };
}

let flushing = false;
export async function flushActivity(supabase, userId) {
  if (flushing || !userId) return 0;
  const mine = read().filter((row) => row.user_id === userId);
  if (!mine.length) return 0;
  flushing = true;
  const finished = new Set();
  try {
    for (const row of mine) {
      const { error } = await save(supabase, [row]);
      if (isConnectionError(error)) break;
      // A refused row (for example its device was deleted) can never be saved.
      if (error) console.warn('Waiting activity log dropped:', error.message);
      finished.add(row.id);
    }
  } catch { /* still offline */ } finally {
    write(read().filter((row) => !finished.has(row.id)));
    flushing = false;
  }
  return finished.size;
}
