// A board goes "offline" simply because time passes, so the page can work that
// out from the last_seen value it already has. Database reads are only a safety
// net: slow while Realtime is delivering, faster when it has gone quiet, and
// paused while the tab is hidden.
export const TICK_MS = 5_000;
export const REALTIME_FRESH_MS = 90_000;
export const SLOW_REFRESH_MS = 60_000;
export const FAST_REFRESH_MS = 20_000;

export function nextRefreshInterval(lastEventAt, now) {
  return lastEventAt && now - lastEventAt < REALTIME_FRESH_MS ? SLOW_REFRESH_MS : FAST_REFRESH_MS;
}

export function startPresenceRefresh({ refresh, onTick, slackMs = 0, doc = document, clock = Date.now }) {
  let lastEventAt = 0;
  let lastFetchAt = clock();
  let ticks = 0;

  const run = () => {
    lastFetchAt = clock();
    void refresh();
  };
  const timer = setInterval(() => {
    if (doc.visibilityState !== 'visible') return;
    ticks += 1;
    if (ticks % 3 === 0) onTick?.();
    const now = clock();
    if (now - lastFetchAt >= nextRefreshInterval(lastEventAt, now) + slackMs) run();
  }, TICK_MS);
  const onVisible = () => {
    if (doc.visibilityState === 'visible' && clock() - lastFetchAt > 5_000) run();
  };
  doc.addEventListener('visibilitychange', onVisible);

  return {
    noteEvent() { lastEventAt = clock(); },
    noteFetch() { lastFetchAt = clock(); },
    stop() {
      clearInterval(timer);
      doc.removeEventListener('visibilitychange', onVisible);
    },
  };
}
