'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, LoaderCircle, Phone, Video } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { copyTextToClipboard } from '@/lib/clipboard';
import { createMeetingUrl, meetingEventsTopic, meetingInviteTopic } from '@/lib/adminMeetings';
import MeetingBackSelect from '@/app/meeting/MeetingBackSelect';

const RING_TIMEOUT_MS = 45_000;

async function sendIncomingCall(userId, payload) {
  const channel = supabase.channel(meetingInviteTopic(userId), { config: { private: true, broadcast: { self: false, ack: true } } });
  const subscribed = new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error('The call invite could not connect.')), 7000);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') { window.clearTimeout(timeout); resolve(); }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { window.clearTimeout(timeout); reject(new Error('The call invite could not connect.')); }
    });
  });
  try {
    await subscribed;
    await channel.send({ type: 'broadcast', event: 'incoming-call', payload });
  } finally {
    window.setTimeout(() => { void supabase.removeChannel(channel); }, 400);
  }
}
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
  const [teamMembers, setTeamMembers] = useState([]);
  const [inviteStatuses, setInviteStatuses] = useState({});
  const [inviteesLoading, setInviteesLoading] = useState(false);
  const [meetingNotice, setMeetingNotice] = useState('');
  const callTimersRef = useRef(new Map());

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
  const invitees = teamMembers.filter((person) => String(person.id) !== String(user?.id));

  useEffect(() => {
    if (!accessToken || !canManage || meeting?.status !== 'live') {
      setTeamMembers([]);
      setInviteesLoading(false);
      return undefined;
    }
    let live = true;
    setInviteesLoading(true);
    void (async () => {
      try {
        const response = await fetch('/api/admin/meet', { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'Could not load the admin team');
        if (live) setTeamMembers(result.people || []);
      } catch (failure) {
        if (live) setMeetingNotice(failure.message || 'Could not load the admin team');
      } finally {
        if (live) setInviteesLoading(false);
      }
    })();
    return () => { live = false; };
  }, [accessToken, canManage, meeting?.status]);

  useEffect(() => {
    if (!accessToken || !canManage || meeting?.status !== 'live' || !teamMembers.length || !user?.id) return undefined;
    const channel = supabase.channel(meetingEventsTopic(meeting.id), { config: { private: true, broadcast: { self: false } } });
    channel.on('broadcast', { event: 'call-status' }, ({ payload }) => {
      if (String(payload?.hostUserId) !== String(user.id) || !payload?.userId) return;
      const person = teamMembers.find((member) => String(member.id) === String(payload.userId));
      if (!person) return;
      if (payload.status === 'accepted') {
        const timer = callTimersRef.current.get(person.email);
        if (timer) window.clearTimeout(timer);
        callTimersRef.current.delete(person.email);
        setInviteStatuses((current) => ({ ...current, [person.email]: { ...current[person.email], userId: person.id, status: 'accepted' } }));
      } else if (payload.status === 'declined') {
        const timer = callTimersRef.current.get(person.email);
        if (timer) window.clearTimeout(timer);
        callTimersRef.current.delete(person.email);
        setInviteStatuses((current) => { const next = { ...current }; delete next[person.email]; return next; });
        setMeetingNotice(`${person.name} declined the call.`);
      }
    }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [accessToken, canManage, meeting?.id, meeting?.status, teamMembers, user?.id]);

  useEffect(() => () => {
    for (const timer of callTimersRef.current.values()) window.clearTimeout(timer);
    callTimersRef.current.clear();
  }, []);
  useEffect(() => {
    if (!meetingNotice) return undefined;
    const timer = window.setTimeout(() => setMeetingNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [meetingNotice]);

  const markInviteesConnected = useCallback((connectedPeople) => {
    const connectedIds = new Set(connectedPeople.map((person) => String(person.id)));
    setInviteStatuses((current) => {
      let next = current;
      for (const person of teamMembers) {
        if (!connectedIds.has(String(person.id))) continue;
        const timer = callTimersRef.current.get(person.email);
        if (timer) window.clearTimeout(timer);
        callTimersRef.current.delete(person.email);
        next = { ...next, [person.email]: { userId: person.id, status: 'connected' } };
      }
      return next;
    });
  }, [teamMembers]);

  const callTeamMember = async (person) => {
    if (!room || !canManage || !person?.email || inviteStatuses[person.email]?.status === 'calling') return;
    const existingTimer = callTimersRef.current.get(person.email);
    if (existingTimer) window.clearTimeout(existingTimer);
    callTimersRef.current.delete(person.email);
    setInviteStatuses((current) => ({ ...current, [person.email]: { status: 'calling', userId: person.id || null } }));
    try {
      const response = await fetch('/api/admin/meet', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: person.email, roomId: room.id, roomUrl: room.url, title: room.title }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not call this team member');
      const targetUserId = result.recipientUserId || person.id;
      if (targetUserId) {
        const expiresAt = result.expiresAt || new Date(Date.now() + RING_TIMEOUT_MS).toISOString();
        const remainingMs = Math.max(0, new Date(expiresAt).getTime() - Date.now());
        if (!remainingMs) throw new Error('The call invite expired before it could connect. Please call again.');
        const timer = window.setTimeout(() => {
          setInviteStatuses((current) => { const next = { ...current }; delete next[person.email]; return next; });
          callTimersRef.current.delete(person.email);
          setMeetingNotice(`No answer from ${person.name}. The call invite was cleared.`);
        }, remainingMs);
        callTimersRef.current.set(person.email, timer);
        await sendIncomingCall(targetUserId, {
          callId: result.callId,
          toUserId: targetUserId,
          meeting: room,
          from: { id: user.id, name: user.user_metadata?.full_name || user.user_metadata?.name || user.email },
          expiresAt,
        });
        setInviteStatuses((current) => ['accepted', 'connected'].includes(current[person.email]?.status)
          ? current
          : { ...current, [person.email]: { status: 'calling', userId: targetUserId } });
        setMeetingNotice(`Calling ${person.name} in VikaTech.`);
      } else if (result.emailSent) {
        setInviteStatuses((current) => ({ ...current, [person.email]: { status: 'sent', userId: null } }));
        setMeetingNotice(`Call link emailed to ${person.email}.`);
      } else {
        throw new Error(`Could not reach ${person.name}. Copy the meeting link and share it directly.`);
      }
    } catch (failure) {
      const timer = callTimersRef.current.get(person.email);
      if (timer) window.clearTimeout(timer);
      callTimersRef.current.delete(person.email);
      setInviteStatuses((current) => { const next = { ...current }; delete next[person.email]; return next; });
      setMeetingNotice(failure.message || 'Could not call this team member');
    }
  };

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

  const navigateFromMeeting = (destination) => {
    window.location.assign(destination);
  };

  const currentUser = user ? {
    id: user.id,
    email: user.email || '',
    name: user.user_metadata?.full_name || user.user_metadata?.name || user.email || 'VikaTech user',
  } : null;

  return (
    <main className="fixed inset-0 z-[100] flex h-dvh min-h-0 w-screen flex-col overflow-hidden bg-background text-text">
      <div className="flex min-h-0 w-full flex-1 flex-col">
        {!(meeting?.status === 'live' && !left) && <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-3 py-2 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent"><Video size={18} /></span><div className="min-w-0"><p className="text-[8px] font-black uppercase tracking-[.18em] text-accent">VikaTech meetings</p><p className="truncate text-xs font-black sm:text-sm">{room?.title || 'Project meeting'}</p></div></div>
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-2"><MeetingBackSelect onNavigate={navigateFromMeeting} /><button type="button" onClick={() => void copyLink()} className="min-h-9 rounded-lg border border-border px-3 text-[10px] font-black text-text">{copied ? 'Copied' : 'Copy link'}</button></div>
        </header>}

        {loading ? <div className="flex min-h-[60vh] items-center justify-center gap-3 text-sm font-bold text-text-muted"><LoaderCircle size={18} className="animate-spin text-accent" /> Loading meeting…</div>
          : !user ? <section className="mx-auto mt-12 max-w-lg rounded-3xl border border-border bg-card p-6 text-center shadow-sm"><h1 className="text-lg font-black">Sign in to join</h1><p className="mt-2 text-xs leading-5 text-text-muted">This VikaTech meeting is limited to the active admin team. Sign in, then reopen this short meeting link.</p><Link href="/login" className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 text-xs font-black text-[var(--btn-text)]">Sign in to VikaTech</Link></section>
          : error ? <section className="mx-auto mt-12 max-w-xl rounded-3xl border border-red-500/25 bg-card p-6 text-center"><h1 className="text-lg font-black">Meeting unavailable</h1><p className="mt-2 text-xs leading-5 text-text-muted">{error}</p><Link href="/admin" className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-4 text-xs font-black"><ArrowLeft size={14} /> Back to admin</Link></section>
          : meeting?.status === 'live' && !left ? <VikaMeetingRoom fullScreen meeting={room} currentUser={currentUser} accessToken={accessToken} isHost={isHost} canManage={canManage} invitees={invitees} inviteStatuses={inviteStatuses} inviteesLoading={inviteesLoading} onInvite={callTeamMember} onConnected={markInviteesConnected} onNotice={setMeetingNotice} onLeave={leaveMeeting} onEnd={endMeeting} onEndComplete={finishEndingMeeting} onCopyLink={copyLink} />
          : left || ['ended', 'cancelled'].includes(meeting?.status) ? <section className="mx-auto mt-12 max-w-lg rounded-3xl border border-border bg-card p-6 text-center shadow-sm"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-500/10 text-slate-500"><Phone size={20} /></span><h1 className="mt-4 text-lg font-black">{left ? 'You left the meeting' : 'This meeting has ended'}</h1><p className="mt-2 text-xs leading-5 text-text-muted">The meeting page can be closed. Your meeting messages and shared files are temporary and are not saved.</p><Link href="/admin" className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-4 text-xs font-black"><ArrowLeft size={14} /> Back to admin</Link></section>
          : <section className="mx-auto mt-12 max-w-xl rounded-3xl border border-border bg-card p-6 text-center shadow-sm sm:p-8"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-500/10 text-sky-700 dark:text-sky-300"><CalendarDays size={22} /></span><p className="mt-4 text-[10px] font-black uppercase tracking-[.18em] text-sky-700 dark:text-sky-300">{meeting?.status === 'scheduled' ? 'Scheduled meeting' : 'Meeting not started'}</p><h1 className="mt-1 text-xl font-black">{meeting?.title}</h1><p className="mt-2 text-xs text-text-muted">{meeting?.scheduled_at ? displayTime(meeting.scheduled_at) : 'Waiting for the host to open the room.'}</p>
            {error && <p role="alert" className="mt-4 rounded-xl border border-red-500/25 bg-red-500/[.06] p-3 text-xs text-red-700 dark:text-red-300">{error}</p>}
            {isHost ? <button type="button" disabled={Boolean(busy)} onClick={() => void startScheduledMeeting()} className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-xs font-black text-[var(--btn-text)] disabled:opacity-60">{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Video size={15} />} {busy ? 'Starting…' : 'Start meeting'}</button> : <p className="mt-5 inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-3 text-xs font-bold text-text-muted"><LoaderCircle size={14} className="animate-spin" /> Waiting for the host to start</p>}
          </section>}
      </div>
      {meetingNotice && <div role="status" className="fixed bottom-4 left-1/2 z-[130] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl border border-border bg-card px-4 py-2.5 text-xs font-bold text-text shadow-2xl">{meetingNotice}</div>}
    </main>
  );
}
