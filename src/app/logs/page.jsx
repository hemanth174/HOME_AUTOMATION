'use client';

import AppSelect from '@/components/AppSelect';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { RotateCcw, ScrollText, Search, SlidersHorizontal, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import Toast from '@/components/Toast';
import { activitySource, activityState, dedupeActivityLogs } from '@/lib/activityLogUtils';
import { subscribeLive } from '@/lib/liveSync';
import { flushActivity } from '@/lib/activityLogger';

const PAGE_SIZE = 200;
const RETENTION_DAYS = 14;

export default function LogsPage() {
  const [user, setUser] = useState(null);
  const [boards, setBoards] = useState([]);
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Raw rows. Duplicates are hidden only when shown, so paging stays correct.
  const [rawLogs, setRawLogs] = useState([]);
  const logs = useMemo(() => dedupeActivityLogs(rawLogs), [rawLogs]);
  const loadedRef = useRef(PAGE_SIZE);
  const [search, setSearch] = useState('');
  const [boardFilter, setBoardFilter] = useState('all');
  const [deviceFilter, setDeviceFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [showFilters, setShowFilters] = useState(false);
  const [toast, setToast] = useState('');

  // Modal confirm state
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Auth check
  useEffect(() => {
    const checkAuth = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        window.location.href = '/login';
        return;
      }
      setUser(user);
    };
    checkAuth();
  }, []);

  // Loads everything that is currently on screen in one go.
  const fetchLogs = useCallback(async () => {
    if (!user) return;
    const wanted = Math.min(loadedRef.current, 1000);
    const [logsRes, boardsRes, devicesRes] = await Promise.all([
      supabase
        .from('activity_logs')
        .select('id, created_at, action, device_name, triggered_by, device_id')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(wanted),
      supabase.from('boards').select('id, name, board_identifier').eq('user_id', user.id),
      supabase.from('devices').select('id, name, board_id').eq('user_id', user.id),
    ]);
    if (logsRes.data) {
      const oldest = logsRes.data.at(-1)?.created_at;
      const full = logsRes.data.length === wanted;
      // Keep older pages the person has already opened.
      setRawLogs((prev) => (full
        ? [...logsRes.data, ...prev.filter((log) => new Date(log.created_at) < new Date(oldest))]
        : logsRes.data));
      setHasOlder((older) => full && (older || loadedRef.current <= wanted));
    } else {
      setToast('Could not load activity logs. Check your connection.');
    }
    if (boardsRes.data) setBoards(boardsRes.data);
    if (devicesRes.data) setDevices(devicesRes.data);
    setLoading(false);
  }, [user]);

  useEffect(() => { void fetchLogs(); }, [fetchLogs]);

  const loadOlder = async () => {
    const oldest = rawLogs.at(-1);
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    const { data, error } = await supabase
      .from('activity_logs')
      .select('id, created_at, action, device_name, triggered_by, device_id')
      .eq('user_id', user.id)
      .lte('created_at', oldest.created_at)
      .order('created_at', { ascending: false })
      .limit(PAGE_SIZE);
    setLoadingOlder(false);
    if (error) { setToast('Could not load older logs. Please retry.'); return; }
    loadedRef.current += PAGE_SIZE;
    setHasOlder(data.length === PAGE_SIZE);
    setRawLogs((prev) => {
      const known = new Set(prev.map((log) => log.id));
      return [...prev, ...data.filter((log) => !known.has(log.id))];
    });
  };

  // Realtime subscription
  useEffect(() => {
    if (!user) return undefined;
    const channel = supabase
      .channel('activity-logs-realtime')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'activity_logs', filter: `user_id=eq.${user.id}` },
        (payload) => {
          setRawLogs((prev) => [payload.new, ...prev.filter((log) => log.id !== payload.new.id)]
            .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
        }
      );
    return subscribeLive(supabase, channel, async () => {
      await flushActivity(supabase, user.id);
      await fetchLogs();
    });
  }, [user, fetchLogs]);

  const handleClearLogs = () => {
    setShowConfirmModal(true);
  };

  const executeClearLogs = async () => {
    try {
      const { error } = await supabase.rpc('move_to_trash', { p_kind: 'activity_log' });
      if (error) throw error;
      setRawLogs([]);
      setHasOlder(false);
      setToast('Logs moved to Trash for 30 days');
      setShowConfirmModal(false);
    } catch (e) {
      setToast('Failed to clear logs');
    }
  };

  const getBoardIdentifier = (log) => {
    if (!log.device_id) return 'board_main';
    const device = devices.find(d => d.id === log.device_id);
    if (!device) return 'board_main';
    const board = boards.find(b => b.id === device.board_id);
    return board ? board.board_identifier : 'board_main';
  };

  const getTriggerSource = activitySource;

  const getOrdinalSuffix = (day) => {
    if (day > 3 && day < 21) return 'th';
    switch (day % 10) {
      case 1:  return 'st';
      case 2:  return 'nd';
      case 3:  return 'rd';
      default: return 'th';
    }
  };

  const formatLogTime = (dateString) => {
    const date = new Date(dateString);
    const day = date.getDate();
    const month = date.toLocaleDateString([], { month: 'short' });
    const hours = date.getHours();
    const minutes = date.getMinutes();
    const seconds = date.getSeconds();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const formattedHours = String(hours % 12 || 12).padStart(2, '0');
    const formattedMinutes = String(minutes).padStart(2, '0');
    const formattedSeconds = String(seconds).padStart(2, '0');
    return `${day}${getOrdinalSuffix(day)} ${month} ${formattedHours}:${formattedMinutes}:${formattedSeconds} ${ampm}`;
  };

  const getLogState = activityState;

  const filterOptions = useMemo(() => {
    const boardIds = new Set();
    const deviceIds = new Set();
    const sources = new Set();

    logs.forEach((log) => {
      boardIds.add(getBoardIdentifier(log));
      if (log.device_id) deviceIds.add(String(log.device_id));
      sources.add(getTriggerSource(log.triggered_by));
    });

    return {
      boardIds: [...boardIds].sort(),
      deviceIds: [...deviceIds].sort((a, b) => {
        const deviceA = devices.find((device) => String(device.id) === a);
        const deviceB = devices.find((device) => String(device.id) === b);
        return (deviceA?.name || a).localeCompare(deviceB?.name || b);
      }),
      sources: [...sources].sort(),
    };
  }, [logs, boards, devices]);

  const resetFilters = () => {
    setSearch('');
    setBoardFilter('all');
    setDeviceFilter('all');
    setSourceFilter('all');
    setStateFilter('all');
    setDateFilter('all');
  };

  const hasActiveFilters = Boolean(
    search.trim() ||
    boardFilter !== 'all' ||
    deviceFilter !== 'all' ||
    sourceFilter !== 'all' ||
    stateFilter !== 'all' ||
    dateFilter !== 'all',
  );

  const filteredLogs = useMemo(() => {
    const term = search.toLowerCase().trim();
    const now = Date.now();
    const dateCutoff =
      dateFilter === 'today'
        ? new Date(new Date().setHours(0, 0, 0, 0)).getTime()
        : dateFilter === '7'
          ? now - 7 * 24 * 60 * 60 * 1000
            : null;

    return logs.filter((log) => {
      const boardIdVal = getBoardIdentifier(log).toLowerCase();
      const triggerSource = getTriggerSource(log.triggered_by).toLowerCase();
      const stateVal = getLogState(log);
      const createdAt = new Date(log.created_at).getTime();
      const matchesSearch = !term || (
        (log.device_name || '').toLowerCase().includes(term) ||
        (log.action || '').toLowerCase().includes(term) ||
        (log.triggered_by || '').toLowerCase().includes(term) ||
        boardIdVal.includes(term) ||
        triggerSource.includes(term) ||
        stateVal === term
      );
      return (
        matchesSearch &&
        (boardFilter === 'all' || getBoardIdentifier(log) === boardFilter) &&
        (deviceFilter === 'all' || String(log.device_id || '') === deviceFilter) &&
        (sourceFilter === 'all' || getTriggerSource(log.triggered_by) === sourceFilter) &&
        (stateFilter === 'all' || stateVal === stateFilter) &&
        (dateCutoff === null || createdAt >= dateCutoff)
      );
    });
  }, [logs, search, boardFilter, deviceFilter, sourceFilter, stateFilter, dateFilter, boards, devices]);

  return (
    <>
      <div className="dashboard-container animate-fade-up" aria-busy={loading}>
      {/* Header */}
      <div className="ml-1 mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-black uppercase tracking-wider text-text">Activity Logs</h1>
          <span className="text-xs font-bold text-text-muted">Kept for {RETENTION_DAYS} days. We email you a PDF report before older logs are deleted.</span>
        </div>

        {logs.length > 0 && (
          <button
            onClick={handleClearLogs}
            className="py-1.5 px-3 border border-red-500/30 bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white rounded-md text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer"
          >
            Clear All Logs
          </button>
        )}
      </div>

      {/* Controls */}
      <div className="mb-4 flex items-center gap-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search logs</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            className="min-h-11 w-full rounded-xl border border-border bg-input py-2 pl-9 pr-3 text-base font-bold text-text outline-0 transition-colors placeholder:text-text-muted focus:border-accent sm:min-h-10 sm:text-xs"
            placeholder="Search device, action, board, or source"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button
          type="button"
          onClick={() => setShowFilters(true)}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-border bg-card px-3 text-[10px] font-black uppercase tracking-wider text-text transition-colors hover:border-accent hover:text-accent sm:min-h-10 sm:px-4"
          aria-label="Open log filters"
        >
          <SlidersHorizontal size={15} />
          <span className="hidden sm:inline">Filters</span>
          {hasActiveFilters && (
            <span className="rounded-full bg-accent px-1.5 py-0.5 text-[9px] text-[var(--btn-text)]">
              {filteredLogs.length}/{logs.length}
            </span>
          )}
        </button>
      </div>

      {/* Logs Container */}
      <div className="border border-border bg-card rounded-2xl shadow-lg overflow-hidden max-h-[600px] overflow-y-auto">
        {loading ? (
          <div className="min-h-[260px]" aria-hidden="true" />
        ) : filteredLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center select-none gap-4">
            <div className="w-12 h-12 rounded-2xl bg-accent-bg flex items-center justify-center text-accent border border-accent/20 shadow-gold-glow">
              <ScrollText size={24} className="stroke-[2.5px]" />
            </div>
            <div className="flex flex-col gap-1 max-w-xs mx-auto">
              <h3 className="text-sm font-extrabold text-text tracking-tight">
                {hasActiveFilters ? 'No Matches Found' : 'No Activity Logs'}
              </h3>
              <p className="text-xs text-text-muted font-semibold leading-relaxed">
                  {hasActiveFilters
                    ? 'We couldn\'t find any logs matching your filter query. Try searching another term.'
                  : 'Switch events will be shown here. Logs are kept for 14 days, then emailed to you as a PDF report.'}
              </p>
            </div>
          </div>
        ) : (
          <>
          <div className="divide-y divide-border/30 sm:hidden">
            {filteredLogs.map((log) => {
              const isActionOn = getLogState(log) === 'on';
              return (
                <article key={log.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-text">{log.device_name || 'Device'}</p>
                    <p className="truncate text-[11px] font-semibold text-text-muted mt-1">{getBoardIdentifier(log)} · {getTriggerSource(log.triggered_by)}</p>
                    <p className="text-[10px] font-semibold text-text-muted mt-1">{formatLogTime(log.created_at)}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] font-black uppercase tracking-wider ${isActionOn ? 'bg-accent text-[var(--btn-text)]' : 'bg-border text-text-muted'}`}>
                    {isActionOn ? 'ON' : 'OFF'}
                  </span>
                </article>
              );
            })}
          </div>
          <div className="hidden w-full overflow-x-auto sm:block">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="border-b border-border/40 text-text-muted text-[10px] uppercase tracking-wider font-extrabold select-none">
                  <th className="py-4 px-6 font-extrabold">board_id</th>
                  <th className="py-4 px-6 font-extrabold">device name</th>
                  <th className="py-4 px-6 font-extrabold">time</th>
                  <th className="py-4 px-6 font-extrabold text-right">state</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/20 text-xs font-semibold text-text">
                {filteredLogs.map((log) => {
                  const isActionOn = getLogState(log) === 'on';
                  const boardIdentifier = getBoardIdentifier(log);
                  const triggerSource = getTriggerSource(log.triggered_by);
                  
                  return (
                    <tr key={log.id} className="hover:bg-white/[0.01] transition-colors">
                      <td className="py-3.5 px-6 font-mono text-[11px] text-text-muted">
                        {boardIdentifier}
                      </td>
                      <td className="py-3.5 px-6 font-bold">
                        <span className="text-text">{log.device_name || 'Device'}</span>
                        <span className="text-text-muted font-bold text-[10px] ml-1.5">
                          ({triggerSource})
                        </span>
                      </td>
                      <td className="py-3.5 px-6 text-text-muted font-bold">
                        {formatLogTime(log.created_at)}
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <span 
                          className={`inline-flex items-center justify-center min-w-[54px] py-1 px-3 rounded-full text-[9px] font-black uppercase tracking-wider select-none ${
                            isActionOn 
                              ? 'bg-accent text-[var(--btn-text)] shadow-gold-glow font-black' 
                              : 'bg-border text-text-muted'
                          }`}
                        >
                          {isActionOn ? 'ON' : 'OFF'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
        {!loading && hasOlder && (
          <div className="border-t border-border/40 p-4 text-center">
            <button
              type="button"
              onClick={loadOlder}
              disabled={loadingOlder}
              className="min-h-11 rounded-xl border border-border bg-card px-5 text-xs font-extrabold text-text transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
            >
              {loadingOlder ? 'Loading' : 'Show older logs'}
            </button>
          </div>
        )}
      </div>
    </div>

      <Toast message={toast} onClose={() => setToast('')} />

      {showFilters && (
        <div
          className="fixed inset-0 z-[1050] flex items-end justify-center bg-black/65 backdrop-blur-sm md:items-stretch md:justify-end"
          onClick={() => setShowFilters(false)}
        >
          <div className="absolute inset-0" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="log-filters-title"
            className="relative z-10 flex max-h-[92svh] w-full flex-col overflow-hidden rounded-t-[24px] border border-border bg-card shadow-2xl max-md:max-h-[88svh] max-md:rounded-t-[24px] max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 md:h-full md:max-h-none md:max-w-md md:rounded-none md:border-y-0 md:border-r-0"
            onClick={(event) => event.stopPropagation()}
          >
            <div data-sheet-drag-zone="1" className="shrink-0 touch-none">
              <div
                data-sheet-handle="1"
                className="mx-auto mt-2.5 flex h-7 w-20 cursor-grab items-start justify-center active:cursor-grabbing md:hidden"
                aria-label="Drag down to close filters"
              >
                <span className="mt-1.5 h-1 w-12 rounded-full bg-border" />
              </div>
              <header className="flex items-center justify-between gap-3 border-b border-border p-4 sm:p-5">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[.18em] text-accent">Activity logs</p>
                  <h2 id="log-filters-title" className="mt-1 text-lg font-black text-text">Filter activity</h2>
                </div>
                <button
                  type="button"
                  data-sheet-close="1"
                  onClick={() => setShowFilters(false)}
                  aria-label="Close filters"
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border text-text-muted transition-colors hover:text-text"
                >
                  <X size={16} />
                </button>
              </header>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              <div className="grid gap-3">
                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-text-muted">Board</span>
                  <AppSelect
                    value={boardFilter}
                    onChange={(e) => setBoardFilter(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-border bg-input px-3 py-2 text-base font-bold text-text outline-0 focus:border-accent sm:text-sm"
                  >
                    <option value="all">All boards</option>
                    {filterOptions.boardIds.map((boardId) => {
                      const board = boards.find((item) => item.board_identifier === boardId);
                      return (
                        <option key={boardId} value={boardId}>
                          {board?.name ? `${board.name} · ${boardId}` : boardId}
                        </option>
                      );
                    })}
                  </AppSelect>
                </label>

                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-text-muted">Device</span>
                  <AppSelect
                    value={deviceFilter}
                    onChange={(e) => setDeviceFilter(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-border bg-input px-3 py-2 text-base font-bold text-text outline-0 focus:border-accent sm:text-sm"
                  >
                    <option value="all">All devices</option>
                    {filterOptions.deviceIds.map((deviceId) => {
                      const device = devices.find((item) => String(item.id) === deviceId);
                      return (
                        <option key={deviceId} value={deviceId}>
                          {device?.name || 'Unknown device'}
                        </option>
                      );
                    })}
                  </AppSelect>
                </label>

                <label className="grid gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-text-muted">Trigger source</span>
                  <AppSelect
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-border bg-input px-3 py-2 text-base font-bold text-text outline-0 focus:border-accent sm:text-sm"
                  >
                    <option value="all">All sources</option>
                    {filterOptions.sources.map((source) => (
                      <option key={source} value={source}>{source}</option>
                    ))}
                  </AppSelect>
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="grid gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-text-muted">State</span>
                    <AppSelect
                      value={stateFilter}
                      onChange={(e) => setStateFilter(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-border bg-input px-3 py-2 text-base font-bold text-text outline-0 focus:border-accent sm:text-sm"
                    >
                      <option value="all">All states</option>
                      <option value="on">ON only</option>
                      <option value="off">OFF only</option>
                    </AppSelect>
                  </label>

                  <label className="grid gap-1.5">
                    <span className="text-[10px] font-black uppercase tracking-wider text-text-muted">Date range</span>
                    <AppSelect
                      value={dateFilter}
                      onChange={(e) => setDateFilter(e.target.value)}
                      className="min-h-11 w-full rounded-xl border border-border bg-input px-3 py-2 text-base font-bold text-text outline-0 focus:border-accent sm:text-sm"
                    >
                      <option value="all">Any time</option>
                      <option value="today">Today</option>
                      <option value="7">Last 7 days</option>
                    </AppSelect>
                  </label>
                </div>
              </div>
            </div>

            <footer className="flex flex-col-reverse gap-2 border-t border-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-between sm:p-5">
              <button
                type="button"
                onClick={resetFilters}
                disabled={!hasActiveFilters}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border px-4 text-xs font-black text-text-muted transition-colors hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw size={14} />
                Reset filters
              </button>
              <button
                type="button"
                data-sheet-close="1"
                onClick={() => setShowFilters(false)}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-5 text-xs font-black text-[var(--btn-text)] transition-opacity hover:opacity-90"
              >
                Apply filters
              </button>
            </footer>
          </div>
        </div>
      )}

      {showConfirmModal && (
        <div className="vt-desktop-drawer fixed inset-0 z-[1000] flex items-center justify-center bg-black/65 p-[22px] backdrop-blur-md animate-scale-in max-md:items-end max-md:p-0" onClick={() => setShowConfirmModal(false)}>
          <div 
            className="vt-desktop-drawer-panel max-h-[82vh] w-[min(100%,420px)] overflow-auto rounded-[18px] border border-border bg-card p-6 shadow-2xl backdrop-blur-xl animate-fade-up max-md:w-full max-md:max-h-[85vh] max-md:rounded-t-[24px] max-md:rounded-b-none max-md:border-t max-md:border-x-0 max-md:border-b-0 max-md:pb-24 max-md:animate-slide-up max-md:shadow-none flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div data-sheet-drag-zone="1" className="shrink-0 touch-none">
              <div data-sheet-handle="1" className="hidden max-md:block w-12 h-1 cursor-grab touch-none bg-border rounded-full mx-auto mb-5 shrink-0 active:cursor-grabbing" />
              <h2 className="mb-2 text-lg font-extrabold text-text">Clear Activity Logs</h2>
              <p className="text-xs text-text-muted mb-6 leading-relaxed font-semibold">
                Move all activity logs to Trash? You can restore them within 30 days.
              </p>
            </div>
            <div className="flex justify-end gap-2.5 max-md:w-full max-md:flex-col-reverse">
              <button
                type="button"
                data-sheet-close="1"
                className="inline-flex min-h-[36px] items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-xs font-semibold text-text transition-all hover:bg-card-alt cursor-pointer max-md:w-full"
                onClick={() => setShowConfirmModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inline-flex min-h-[36px] items-center justify-center gap-2 rounded-lg bg-red-600 text-white px-5 py-2 text-xs font-extrabold hover:bg-red-700 cursor-pointer shadow-[0_4px_12px_rgba(220,38,38,0.2)] max-md:w-full"
                onClick={executeClearLogs}
              >
                Clear Logs
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
