// Realtime sends each change once. A change made while the page was still
// connecting, asleep or offline is never repeated, so every live page also
// re-reads its data at those moments.
export const USER_SYNC_EVENT = 'vikatech-user-sync';
const MIN_GAP_MS = 1_000;
const HIDDEN_MS = 5_000;

export function createResync(resync, { win = window, doc = document, clock = Date.now } = {}) {
  let lastRunAt = -Infinity;
  let hiddenAt = 0;
  let timer = null;
  let stopped = false;

  const run = () => {
    timer = null;
    if (stopped) return;
    lastRunAt = clock();
    void resync();
  };
  // Several triggers often arrive together (online + reconnect). Run once now
  // and once more at the end of the gap, so the last change is always included.
  const request = () => {
    if (stopped || timer) return;
    const wait = lastRunAt + MIN_GAP_MS - clock();
    if (wait <= 0) run();
    else timer = setTimeout(run, wait);
  };
  const onVisibility = () => {
    if (doc.visibilityState !== 'visible') hiddenAt = clock();
    else if (hiddenAt && clock() - hiddenAt > HIDDEN_MS) request();
  };
  win.addEventListener('online', request);
  win.addEventListener(USER_SYNC_EVENT, request);
  doc.addEventListener('visibilitychange', onVisibility);
  return {
    request,
    stop() {
      stopped = true;
      clearTimeout(timer);
      win.removeEventListener('online', request);
      win.removeEventListener(USER_SYNC_EVENT, request);
      doc.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

/** Subscribes the channel and keeps the page in step. Returns the clean-up function. */
export function subscribeLive(supabase, channel, resync) {
  const live = createResync(resync);
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') live.request();
  });
  return () => {
    live.stop();
    supabase.removeChannel(channel);
  };
}

const OPTIMISTIC_MS = 5_000;

/**
 * Applies a live device row. Tapping a switch quickly can make the echo of the
 * first tap arrive after the second one; that older echo must not flip it back.
 */
export function mergeLiveDevice(current, incoming, now = Date.now()) {
  const recent = current?._optimisticAt && now - current._optimisticAt < OPTIMISTIC_MS;
  if (!recent) return incoming;
  const marks = { _lastSource: current._lastSource, _optimisticAt: current._optimisticAt, _sentAt: current._sentAt };
  const older = current._sentAt && incoming.last_changed &&
    new Date(incoming.last_changed).getTime() < new Date(current._sentAt).getTime();
  return older && incoming.is_on !== current.is_on
    ? { ...incoming, is_on: current.is_on, ...marks }
    : { ...incoming, ...marks };
}

export function upsertById(items, row) {
  return items.some((item) => item.id === row.id)
    ? items.map((item) => (item.id === row.id ? { ...item, ...row } : item))
    : [...items, row];
}
