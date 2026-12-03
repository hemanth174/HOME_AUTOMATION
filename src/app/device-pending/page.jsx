'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock3, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Loader from '@/components/Loader';
import { supabase } from '@/lib/supabase';
import { getDeviceId, markDeviceLoggedOut } from '@/lib/deviceSession';

export default function DevicePendingPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const checkApproval = useCallback(async () => {
    setChecking(true);
    setError('');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) {
      router.replace('/login');
      return;
    }
    const deviceId = getDeviceId(session);
    const response = await fetch('/api/device', {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${session.access_token}`, 'X-Device-ID': deviceId },
    }).catch(() => null);
    if (!response) {
      setError('Could not check approval. Check your connection and try again.');
      setChecking(false);
      setLoading(false);
      return;
    }
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) {
      await supabase.auth.signOut({ scope: 'local' });
      router.replace('/login');
      return;
    }
    if (!response.ok) {
      setError(payload.error || 'Could not check this device.');
      setChecking(false);
      setLoading(false);
      return;
    }
    const current = payload.devices?.find((device) => device.device_id === deviceId);
    if (current?.status === 'approved') {
      router.replace('/');
      return;
    }
    if (current?.status === 'revoked') {
      await supabase.auth.signOut({ scope: 'local' });
      router.replace('/login');
      return;
    }
    setChecking(false);
    setLoading(false);
  }, [router]);

  useEffect(() => {
    checkApproval();
    const interval = window.setInterval(checkApproval, 5000);
    return () => window.clearInterval(interval);
  }, [checkApproval]);

  const signOut = async () => {
    await markDeviceLoggedOut().catch(() => {});
    await supabase.auth.signOut({ scope: 'local' });
    router.replace('/login');
  };

  if (loading) return <Loader message="Checking device approval..." />;

  return (
    <main className="fixed inset-0 z-[1000] flex min-h-screen items-center justify-center p-3 text-text animate-fade-in max-md:items-end max-md:p-0" style={{ backgroundColor: 'var(--device-approval-backdrop)' }}>
      <section aria-labelledby="device-approval-title" data-sheet-drag-owner="1" className="relative w-full max-w-lg rounded-3xl border-2 p-5 animate-scale-in motion-reduce:animate-none sm:p-9 max-md:max-h-[82vh] max-md:overflow-y-auto max-md:rounded-b-none max-md:rounded-t-[24px] max-md:border-x-0 max-md:border-b-0 max-md:p-5 max-md:pb-7 max-md:animate-slide-up" style={{ background: 'linear-gradient(145deg, var(--device-approval-surface-start) 0%, var(--device-approval-surface-mid) 48%, var(--device-approval-surface-end) 100%)', borderColor: 'var(--device-approval-border)', boxShadow: '0 24px 60px var(--device-approval-shadow)' }}>
        <div data-sheet-drag-zone="1" className="touch-none">
          <div data-sheet-handle="1" className="mx-auto mb-4 block h-1 w-12 cursor-grab touch-none rounded-full bg-border active:cursor-grabbing md:hidden" aria-label="Approval panel handle" />
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border-2 sm:h-14 sm:w-14" style={{ backgroundColor: 'var(--device-approval-icon-bg)', borderColor: 'var(--device-approval-border)', color: 'var(--device-approval-icon-text)' }}><ShieldCheck size={22} strokeWidth={2.4} /></div>
        <div className="mt-5 text-center">
          <p className="text-[9px] font-black uppercase tracking-[0.18em] sm:text-[10px]" style={{ color: 'var(--device-approval-icon-text)' }}>Device approval</p>
          <h1 id="device-approval-title" className="mt-2 text-xl font-black tracking-tight sm:text-3xl">Waiting for approval</h1>
          <p className="mx-auto mt-3 max-w-md text-[11px] leading-relaxed text-text-muted sm:text-sm">This device is signed in, but it needs approval from one of your already-approved VikaTech devices.</p>
        </div>
        </div>
        <div className="mt-5 flex items-start gap-2.5 rounded-2xl border-2 p-3 sm:mt-7 sm:gap-3 sm:p-4" style={{ backgroundColor: 'var(--device-approval-note-bg)', borderColor: 'var(--device-approval-note-border)' }}>
          <Clock3 className="mt-0.5 shrink-0" style={{ color: 'var(--device-approval-note-text)' }} size={16} />
          <div><p className="text-xs font-extrabold sm:text-sm">Keep this page open</p><p className="mt-1 text-[10px] leading-relaxed text-text-muted sm:text-xs">Approval is checked automatically. Once approved, this device opens the dashboard without signing out your other devices.</p></div>
        </div>
        {error && <p role="alert" className="mt-3 rounded-xl border-2 border-red-500 bg-red-100 p-2.5 text-[10px] font-bold text-red-700 sm:mt-4 sm:p-3 sm:text-xs dark:bg-red-950 dark:text-red-200">{error}</p>}
        <div className="mt-5 flex flex-col gap-2 sm:mt-6 sm:flex-row sm:gap-2.5">
          <button type="button" onClick={checkApproval} disabled={checking} className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-[11px] font-extrabold transition-colors disabled:cursor-wait disabled:opacity-60 sm:min-h-11 sm:px-4 sm:py-2.5 sm:text-xs" style={{ backgroundColor: 'var(--device-approval-button-bg)', color: 'var(--device-approval-button-text)' }}><RefreshCw size={14} className={checking ? 'animate-spin' : ''} />{checking ? 'Checking…' : 'Check approval'}</button>
          <button type="button" onClick={signOut} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-border px-3 py-2 text-[11px] font-extrabold transition-colors hover:border-red-500 hover:bg-red-100 hover:text-red-700 sm:min-h-11 sm:px-4 sm:py-2.5 sm:text-xs dark:hover:bg-red-950 dark:hover:text-red-200"><LogOut size={14} /> Sign out this device</button>
        </div>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-[10px] font-semibold text-text-muted sm:mt-5 sm:text-[11px]"><CheckCircle2 size={12} className="text-emerald-500" /> Other approved devices stay signed in.</p>
      </section>
    </main>
  );
}
