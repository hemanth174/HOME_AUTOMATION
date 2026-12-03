'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Laptop, LoaderCircle, MonitorSmartphone, RefreshCw, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getDeviceId, markDeviceLoggedOut, registerCurrentDevice } from '@/lib/deviceSession';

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

  const loadDevices = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      setError('Your session expired. Please sign in again.');
      setLoading(false);
      return;
    }
    await registerCurrentDevice().catch(() => {});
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
    setCurrentDeviceId(payload.currentDeviceId || deviceId);
    setLoading(false);
  }, []);

  useEffect(() => { loadDevices(); }, [loadDevices]);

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
        <div className="mt-6 flex items-center justify-center gap-2 py-8 text-xs font-bold text-text-muted"><LoaderCircle size={16} className="animate-spin" /> Loading devices…</div>
      ) : !devices.length ? (
        <div className="mt-6 rounded-xl border border-dashed border-border bg-input p-6 text-center text-xs font-semibold text-text-muted">No device sessions have been registered yet. This device will appear after the next refresh.</div>
      ) : (
        <div className="mt-6 overflow-hidden rounded-2xl border border-border">
          <div className="flex items-center justify-between border-b border-border bg-input px-4 py-3"><span className="text-[10px] font-black uppercase tracking-[0.16em] text-text-muted">Devices</span><span className="text-xs font-black text-accent">{devices.filter((device) => device.status === 'approved' && !device.logged_out_at).length} active</span></div>
          <div className="divide-y divide-border">
            {devices.map((device) => {
              const Icon = deviceIcon(device);
              const isCurrent = device.device_id === currentDeviceId;
              const isPending = device.status === 'pending';
              const isRevoked = device.status === 'revoked';
              const isBusy = busyId === device.id;
              return (
                <div key={device.id} className={`flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between ${isCurrent ? 'bg-accent-bg/50' : 'bg-input/40'}`}>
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
      <p className="mt-4 text-[11px] leading-relaxed text-text-muted">New devices start in approval mode. The first device on an account is trusted automatically; later devices wait here until an approved device accepts them. The list is stored in Supabase, not as a local browser-only setting.</p>
    </section>
  );
}
