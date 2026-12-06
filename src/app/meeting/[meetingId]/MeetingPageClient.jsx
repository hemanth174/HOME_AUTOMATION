'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, LoaderCircle, Phone, Video } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { copyTextToClipboard } from '@/lib/clipboard';
import { createMeetingUrl } from '@/lib/adminMeetings';
import VikaMeetingRoom from '@/app/admin/VikaMeetingRoom';

function displayTime(value) {
  if (!value) return 'Time not set';
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'full', timeStyle: 'short' }).format(new Date(value));
}

export default function MeetingPageClient({ meetingId }) {
  const [accessToken, setAccessToken] = useState('');
  const [user, setUser] = useState(null);
  const [meeting, setMeeting] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [left, setLeft] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
    };
  }, []);

  const loadMeeting = useCallback(async (token) => {
    if (!token) return;
    try {
      const response = await fetch(`/api/admin/meetings/${encodeURIComponent(meetingId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'This meeting could not be loaded');
      setMeeting(result.meeting);
      setError('');
    } catch (failure) {
      setError(failure.message || 'This meeting could not be loaded');
    } finally {
      setLoading(false);
    }
  }, [meetingId]);

  useEffect(() => {
    let live = true;
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!live) return;
      setAccessToken(session?.access_token || '');
      setUser(session?.user || null);
      if (session?.access_token) await loadMeeting(session.access_token);
      else setLoading(false);
    })();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!live) return;
      setAccessToken(session?.access_token || '');
      setUser(session?.user || null);
      if (session?.access_token) void loadMeeting(session.access_token);
      else setLoading(false);
    });
    return () => { live = false; subscription.unsubscribe(); };
  }, [loadMeeting]);

  useEffect(() => {
    if (!accessToken || meeting?.status !== 'scheduled') return undefined;
    const timer = window.setInterval(() => { void loadMeeting(accessToken); }, 15_000);
    return () => window.clearInterval(timer);
  }, [accessToken, loadMeeting, meeting?.status]);

  const isHost = Boolean(meeting && user && meeting.host_user_id === user.id);
  const canManage = Boolean(meeting?.canManage || isHost);
  const room = meeting ? {
    ...meeting,
    hostName: meeting.host_name || meeting.host_email || 'VikaTech admin',
    hostUserId: meeting.host_user_id,
    startedAt: meeting.started_at || meeting.created_at,
    isHost,
    canManage,
    url: createMeetingUrl(meeting),
  } : null;

  const startScheduledMeeting = async () => {
    if (!room || busy) return;
    setBusy('start');
    setError('');
    try {
      const response = await fetch(`/api/admin/meetings/${encodeURIComponent(meetingId)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start' }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not start this meeting');
      setMeeting(result.meeting);
    } catch (failure) {
      setError(failure.message || 'Could not start this meeting');
    } finally {
      setBusy('');
    }
  };

  const leaveMeeting = async ({ endedByHost = false } = {}) => {
    if (endedByHost) {
      setMeeting((current) => current ? { ...current, status: 'ended' } : current);
      return;
    }
    setLeft(true);
  };

  const endMeeting = async () => {
    const response = await fetch(`/api/admin/meetings/${encodeURIComponent(meetingId)}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'end' }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not end this meeting');
    return result.meeting;
  };

  const finishEndingMeeting = (endedMeeting) => {
    if (endedMeeting) setMeeting(endedMeeting);
  };

  const copyLink = async () => {
    try {
      await copyTextToClipboard(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
      return true;
    } catch {
      setError('Could not copy the meeting link automatically.');
      return false;
    }
  };

  const currentUser = user ? {
    id: user.id,
    email: user.email || '',
    name: user.user_metadata?.full_name || user.user_metadata?.name || user.email || 'VikaTech user',
  } : null;

  return (
    <main className="fixed inset-0 z-[100] flex h-dvh min-h-0 w-screen flex-col overflow-hidden bg-background text-text">
      <div className="flex min-h-0 w-full flex-1 flex-col">
        {!(meeting?.status === 'live' && !left) && <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><Video size={18} /></span><div className="min-w-0"><p className="text-[8px] font-black uppercase tracking-[.18em] text-accent">VikaTech meetings</p><p className="truncate text-xs font-black sm:text-sm">{room?.title || 'Project meeting'}</p></div></div>
          <div className="flex items-center gap-2"><button type="button" onClick={() => void copyLink()} className="min-h-9 rounded-lg border border-border px-3 text-[10px] font-black text-text">{copied ? 'Copied' : 'Copy link'}</button></div>
        </header>}

        {loading ? <div className="flex min-h-[60vh] items-center justify-center gap-3 text-sm font-bold text-text-muted"><LoaderCircle size={18} className="animate-spin text-accent" /> Loading meeting…</div>
          : !user ? <section className="mx-auto mt-12 max-w-lg rounded-3xl border border-border bg-card p-6 text-center shadow-sm"><h1 className="text-lg font-black">Sign in to join</h1><p className="mt-2 text-xs leading-5 text-text-muted">This VikaTech meeting is limited to the active admin team. Sign in, then reopen this short meeting link.</p><Link href="/login" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 text-xs font-black text-[var(--btn-text)]">Sign in to VikaTech</Link></section>
          : error ? <section className="mx-auto mt-12 max-w-xl rounded-3xl border border-red-500/25 bg-card p-6 text-center"><h1 className="text-lg font-black">Meeting unavailable</h1><p className="mt-2 text-xs leading-5 text-text-muted">{error}</p><Link href="/admin" className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-4 text-xs font-black"><ArrowLeft size={14} /> Back to admin</Link></section>
          : meeting?.status === 'live' && !left ? <VikaMeetingRoom fullScreen meeting={room} currentUser={currentUser} accessToken={accessToken} isHost={isHost} canManage={canManage} invitees={[]} inviteStatuses={{}} onInvite={() => {}} onLeave={leaveMeeting} onEnd={endMeeting} onEndComplete={finishEndingMeeting} onCopyLink={copyLink} />
          : left || ['ended', 'cancelled'].includes(meeting?.status) ? <section className="mx-auto mt-12 max-w-lg rounded-3xl border border-border bg-card p-6 text-center shadow-sm"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-500/10 text-slate-500"><Phone size={20} /></span><h1 className="mt-4 text-lg font-black">{left ? 'You left the meeting' : 'This meeting has ended'}</h1><p className="mt-2 text-xs leading-5 text-text-muted">The meeting page can be closed. Your meeting messages and shared files are temporary and are not saved.</p><Link href="/admin" className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-4 text-xs font-black"><ArrowLeft size={14} /> Back to admin</Link></section>
          : <section className="mx-auto mt-12 max-w-xl rounded-3xl border border-border bg-card p-6 text-center shadow-sm sm:p-8"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-700 dark:text-sky-300"><CalendarDays size={22} /></span><p className="mt-4 text-[10px] font-black uppercase tracking-[.18em] text-sky-700 dark:text-sky-300">{meeting?.status === 'scheduled' ? 'Scheduled meeting' : 'Meeting not started'}</p><h1 className="mt-1 text-xl font-black">{meeting?.title}</h1><p className="mt-2 text-xs text-text-muted">{meeting?.scheduled_at ? displayTime(meeting.scheduled_at) : 'Waiting for the host to open the room.'}</p>
            {error && <p role="alert" className="mt-4 rounded-xl border border-red-500/25 bg-red-500/[.06] p-3 text-xs text-red-700 dark:text-red-300">{error}</p>}
            {isHost ? <button type="button" disabled={Boolean(busy)} onClick={() => void startScheduledMeeting()} className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-xs font-black text-[var(--btn-text)] disabled:opacity-60">{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Video size={15} />} {busy ? 'Starting…' : 'Start meeting'}</button> : <p className="mt-5 inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-3 text-xs font-bold text-text-muted"><LoaderCircle size={14} className="animate-spin" /> Waiting for the host to start</p>}
          </section>}
      </div>
    </main>
  );
}
