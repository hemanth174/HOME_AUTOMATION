'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Laptop, ListFilter, LoaderCircle, MonitorSmartphone, RefreshCw, ShieldCheck, Smartphone, Trash2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getDeviceId, markDeviceLoggedOut, registerCurrentDevice } from '@/lib/deviceSession';

const DEVICE_FILTER_COOKIE = 'vikatech_device_sessions_tab';
const DEVICE_FILTERS = [
  { id: 'signed-in', label: 'Signed-in', description: 'Currently connected' },
  { id: 'denied', label: 'Waiting', description: 'Waiting for approval or signed out' },
  { id: 'revoked', label: 'Revoked', description: 'Blocked devices' },
];

function readDeviceFilterCookie() {
  if (typeof document === 'undefined') return '';
  const cookie = document.cookie.split('; ').find((item) => item.startsWith(`${DEVICE_FILTER_COOKIE}=`));
  if (!cookie) return '';
  try {
    return decodeURIComponent(cookie.slice(DEVICE_FILTER_COOKIE.length + 1));
  } catch {
    return '';
  }
}

function writeDeviceFilterCookie(filterId) {
  if (typeof document === 'undefined') return;
  document.cookie = `${DEVICE_FILTER_COOKIE}=${encodeURIComponent(filterId)}; Max-Age=31536000; Path=/; SameSite=Lax`;
}

function belongsToDeviceFilter(device, filterId) {
  if (filterId === 'signed-in') return device.status === 'approved' && !device.logged_out_at;
  if (filterId === 'revoked') return device.status === 'revoked';
  return device.status === 'pending' || (device.status === 'approved' && Boolean(device.logged_out_at));
}

function formatDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function deviceIcon(device) {
  return /Android|iOS|iPhone|iPad/i.test(device.platform || '') ? Smartphone : Laptop;
}

export default function DeviceSessionsSection() {
  const [devices, setDevices] = useState([]);
  const [currentDeviceId, setCurrentDeviceId] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [activeFilter, setActiveFilter] = useState('signed-in');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const seenWaitingRef = useRef([]);

  const loadDevices = useCallback(async (background = false) => {
    if (background !== true) setLoading(true);
    setError('');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      setError('Your session expired. Please sign in again.');
      setLoading(false);
      return;
    }
    if (background !== true) await registerCurrentDevice().catch(() => {});
    const deviceId = getDeviceId(session);
    const response = await fetch('/api/device', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${session.access_token}`, 'X-Device-ID': deviceId },
    }).catch(() => null);
    const payload = await response?.json().catch(() => ({}));
    if (!response?.ok) {
      setError(payload?.error || 'Could not load signed-in devices.');
      setLoading(false);
      return;
    }
    setDevices(payload.devices || []);
    // A new phone or browser is waiting: show it straight away instead of behind a tab.
    const waiting = (payload.devices || []).filter((device) => device.status === 'pending').map((device) => device.id);
    if (waiting.some((id) => !seenWaitingRef.current.includes(id))) setActiveFilter('denied');
    seenWaitingRef.current = waiting;
    setCurrentDeviceId(payload.currentDeviceId || deviceId);
    setLoading(false);
  }, []);

  useEffect(() => { loadDevices(); }, [loadDevices]);

  // A new device can ask for approval while this list is open.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadDevices(true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [loadDevices]);

  useEffect(() => {
    const savedFilter = readDeviceFilterCookie();
    if (DEVICE_FILTERS.some((filter) => filter.id === savedFilter)) setActiveFilter(savedFilter);
  }, []);

  useEffect(() => {
    if (!mobileFilterOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setMobileFilterOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [mobileFilterOpen]);

  const selectFilter = (filterId) => {
    setActiveFilter(filterId);
    writeDeviceFilterCookie(filterId);
    setMobileFilterOpen(false);
  };

  const filteredDevices = devices.filter((device) => belongsToDeviceFilter(device, activeFilter));
  const activeDeviceCount = devices.filter((device) => belongsToDeviceFilter(device, 'signed-in')).length;

  const updateDevice = async (device, action) => {
    setBusyId(device.id);
    setError('');
    setNotice('');
    const { data: { session } } = await supabase.auth.getSession();
    const response = session?.access_token
      ? await fetch('/api/device', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', 'X-Device-ID': getDeviceId(session) },
        body: JSON.stringify({ action, id: device.id, deviceId: device.device_id }),
      }).catch(() => null)
      : null;
    const payload = await response?.json().catch(() => ({}));
    if (!response?.ok) {
      setError(payload?.error || 'Could not update this device.');
      setBusyId('');
      return;
    }
    setNotice(action === 'approve' ? `${device.device_name} is approved.` : `${device.device_name} can no longer use this account.`);
    setBusyId('');
    loadDevices();
  };

  const signOutCurrentDevice = async () => {
    setBusyId(currentDeviceId);
    await markDeviceLoggedOut().catch(() => {});
    await supabase.auth.signOut({ scope: 'local' });
    window.location.href = '/login';
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-lg sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent-bg text-accent"><MonitorSmartphone size={18} strokeWidth={2.5} /></div>
          <div><h2 className="text-sm font-extrabold tracking-tight sm:text-base">Signed-in devices</h2><p className="mt-1 max-w-xl text-xs leading-relaxed text-text-muted">See how many devices are connected, approve new logins, or revoke one device without signing out the rest.</p></div>
        </div>
        <button type="button" onClick={loadDevices} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-3 text-xs font-extrabold transition-colors hover:border-accent hover:bg-accent-bg disabled:cursor-wait disabled:opacity-60"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh</button>
      </div>

      {error && <div role="alert" className="mt-5 rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs font-bold leading-relaxed text-red-500">{error}</div>}
      {notice && <div role="status" className="mt-5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs font-bold text-emerald-500">{notice}</div>}

      {loading && !devices.length ? (
        <div className="mt-6 min-h-[160px]" aria-busy="true" />
      ) : (
        <div className="mt-6">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-input p-2 sm:hidden">
            <div className="flex min-w-0 items-center gap-2"><ListFilter size={15} className="shrink-0 text-accent" /><span className="truncate text-[11px] font-black text-text-muted">Filter devices</span></div>
            <button type="button" onClick={() => setMobileFilterOpen(true)} aria-haspopup="dialog" aria-expanded={mobileFilterOpen} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl bg-card px-3 text-[11px] font-black text-accent shadow-sm"><span>{DEVICE_FILTERS.find((filter) => filter.id === activeFilter)?.label}</span><span className="rounded-full bg-accent-bg px-1.5 py-0.5 text-[10px]">{filteredDevices.length}</span></button>
          </div>

          <div role="tablist" aria-label="Device session filters" className="hidden gap-2 overflow-x-auto rounded-2xl border border-border bg-input p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex">
            {DEVICE_FILTERS.map((filter) => {
              const count = devices.filter((device) => belongsToDeviceFilter(device, filter.id)).length;
              const isSelected = activeFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  title={filter.description}
                  onClick={() => selectFilter(filter.id)}
                  className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-left transition-colors sm:px-4 ${isSelected ? 'bg-card text-accent shadow-sm' : 'text-text-muted hover:bg-card-alt hover:text-text'}`}
                >
                  <span className="whitespace-nowrap text-[11px] font-black sm:text-xs">{filter.label}</span>
                  <span className={`min-w-5 rounded-full px-1.5 py-0.5 text-center text-[10px] font-black ${isSelected ? 'bg-accent-bg text-accent' : 'bg-card-alt text-text-muted'}`}>{count}</span>
                </button>
              );
            })}
          </div>

          {!devices.length ? (
            <div className="mt-3 rounded-xl border border-dashed border-border bg-input p-6 text-center text-xs font-semibold text-text-muted">No device sessions have been registered yet. This device will appear after the next refresh.</div>
          ) : !filteredDevices.length ? (
            <div className="mt-3 rounded-xl border border-dashed border-border bg-input p-6 text-center">
              <p className="text-xs font-black text-text">No {DEVICE_FILTERS.find((filter) => filter.id === activeFilter)?.label.toLowerCase()} devices</p>
              <p className="mt-1 text-[11px] font-semibold leading-relaxed text-text-muted">{activeFilter === 'denied' ? 'Pending or signed-out devices will appear here.' : activeFilter === 'revoked' ? 'Revoked devices will appear here after access is blocked.' : 'Approved devices that are still signed in will appear here.'}</p>
            </div>
          ) : (
            <div className="mt-3 overflow-hidden rounded-2xl border border-border">
              <div className="flex items-center justify-between border-b border-border bg-input px-4 py-3"><span className="text-[10px] font-black uppercase tracking-[0.16em] text-text-muted">{DEVICE_FILTERS.find((filter) => filter.id === activeFilter)?.label} devices</span><span className="text-xs font-black text-accent">{activeFilter === 'signed-in' ? `${activeDeviceCount} active` : `${filteredDevices.length} total`}</span></div>
              <div className="divide-y divide-border">
                {filteredDevices.map((device) => {
                  const Icon = deviceIcon(device);
                  const isCurrent = device.device_id === currentDeviceId;
                  const isPending = device.status === 'pending';
                  const isRevoked = device.status === 'revoked';
                  const isBusy = busyId === device.id;
                  return (
                    <div key={device.id} className={`flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between ${isCurrent ? 'bg-accent-bg' : 'bg-input'}`}>
                      <div className="flex min-w-0 items-start gap-3">
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${isRevoked ? 'border-border bg-card-alt text-text-muted' : 'border-accent/20 bg-accent-bg text-accent'}`}><Icon size={18} /></div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2"><p className="truncate text-sm font-extrabold">{device.device_name || 'Web device'}</p>{isCurrent && <span className="rounded-full border border-accent/25 bg-accent-bg px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-accent">This device</span>}{isPending && <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-amber-600">Approval needed</span>}{isRevoked && <span className="rounded-full border border-red-500/25 bg-red-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-red-500">Revoked</span>}{!isPending && !isRevoked && device.logged_out_at && <span className="rounded-full border border-border bg-card-alt px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-text-muted">Signed out</span>}</div>
                          <p className="mt-1 text-[11px] font-semibold text-text-muted">{device.platform || 'Web'} · Last seen {formatDate(device.last_seen_at)}</p>
                          <p className="mt-1 text-[10px] font-semibold text-text-muted">Added {formatDate(device.created_at)}</p>
                        </div>
                    </div>
                      <div className="flex shrink-0 flex-wrap gap-2 sm:justify-end">
                        {isPending && <button type="button" onClick={() => updateDevice(device, 'approve')} disabled={isBusy} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-[11px] font-extrabold text-[var(--btn-text)] transition-colors hover:bg-accent-hover disabled:cursor-wait disabled:opacity-60">{isBusy ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />} Approve</button>}
                        {isCurrent && !isRevoked && <button type="button" onClick={signOutCurrentDevice} disabled={isBusy} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-border px-3 text-[11px] font-extrabold transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-500 disabled:cursor-wait disabled:opacity-60">{isBusy ? <LoaderCircle size={13} className="animate-spin" /> : <ShieldCheck size={13} />} Sign out here</button>}
                        {!isCurrent && !isRevoked && <button type="button" onClick={() => updateDevice(device, 'revoke')} disabled={isBusy} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-red-500/25 px-3 text-[11px] font-extrabold text-red-500 transition-colors hover:bg-red-500/10 disabled:cursor-wait disabled:opacity-60">{isBusy ? <LoaderCircle size={13} className="animate-spin" /> : <Trash2 size={13} />} {isPending ? 'Deny' : 'Revoke'}</button>}
                      </div>
                  </div>
                );
              })}
              </div>
            </div>
          )}
        </div>
      )}
      <p className="mt-4 text-[11px] leading-relaxed text-text-muted">New devices start in approval mode. The first device on an account is trusted automatically; later devices wait here until an approved device accepts them. The list is stored in Supabase, not as a local browser-only setting.</p>

      {mobileFilterOpen && (
        <div className="sm:hidden">
          <button type="button" aria-label="Close device filters" onClick={() => setMobileFilterOpen(false)} className="fixed inset-0 z-40 bg-background" />
          <div role="dialog" aria-modal="true" aria-labelledby="mobile-device-filter-title" className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border border-border bg-card p-4 shadow-2xl">
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border" />
            <div className="flex items-center justify-between gap-3">
              <div><h3 id="mobile-device-filter-title" className="text-sm font-black">Filter devices</h3><p className="mt-1 text-[11px] font-semibold text-text-muted">Choose which session state to show.</p></div>
              <button type="button" aria-label="Close device filters" onClick={() => setMobileFilterOpen(false)} className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border text-text-muted hover:bg-card-alt hover:text-text"><X size={17} /></button>
            </div>
            <div role="tablist" aria-label="Mobile device session filters" className="mt-4 grid gap-2">
              {DEVICE_FILTERS.map((filter) => {
                const count = devices.filter((device) => belongsToDeviceFilter(device, filter.id)).length;
                const isSelected = activeFilter === filter.id;
                return (
                  <button key={filter.id} type="button" role="tab" aria-selected={isSelected} onClick={() => selectFilter(filter.id)} className={`flex min-h-12 items-center justify-between rounded-xl border px-3 text-left ${isSelected ? 'border-accent bg-accent-bg text-accent' : 'border-border bg-input text-text hover:border-accent'}`}>
                    <span><span className="block text-xs font-black">{filter.label}</span><span className="mt-0.5 block text-[10px] font-semibold text-text-muted">{filter.description}</span></span>
                    <span className="rounded-full bg-card px-2 py-1 text-[10px] font-black">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

