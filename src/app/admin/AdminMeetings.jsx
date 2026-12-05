'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  Clock3,
  Copy,
  ExternalLink,
  History,
  LoaderCircle,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { createMeetingUrl, meetingEventsTopic, meetingInviteTopic } from '@/lib/adminMeetings';

const RING_TIMEOUT_MS = 45_000;

function initials(name, email) {
  const words = (name || email || 'VT').trim().split(/[\s._-]+/).filter(Boolean);
  return `${words[0]?.[0] || 'V'}${words[1]?.[0] || ''}`.toUpperCase();
}

function localDateTimeValue(date) {
  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return offsetDate.toISOString().slice(0, 16);
}

function mapMeeting(row, currentUser, isMainAdmin = false) {
  return {
    ...row,
    hostName: row.host_name || row.host_email || 'VikaTech admin',
    hostUserId: row.host_user_id,
    startedAt: row.started_at || row.created_at,
    scheduledAt: row.scheduled_at,
    isHost: row.host_user_id === currentUser.id,
    canManage: row.host_user_id === currentUser.id || isMainAdmin,
    url: createMeetingUrl(row),
  };
}

function formatMeetingTime(value) {
  if (!value) return 'Time not set';
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function statusLabel(status) {
  return ({ live: 'Live', scheduled: 'Scheduled', ended: 'Ended', cancelled: 'Cancelled' })[status] || status;
}

async function sendBroadcast(topic, event, payload) {
  const channel = supabase.channel(topic, { config: { private: true, broadcast: { self: false, ack: true } } });
  const subscribed = new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error('The call invite could not connect.')), 7000);
    channel.subscribe((state) => {
      if (state === 'SUBSCRIBED') { window.clearTimeout(timeout); resolve(); }
      if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') { window.clearTimeout(timeout); reject(new Error('The call invite could not connect.')); }
    });
  });
  try {
    await subscribed;
    await channel.send({ type: 'broadcast', event, payload });
  } finally {
    window.setTimeout(() => { void supabase.removeChannel(channel); }, 400);
  }
}

async function cancelInvite(userId, meetingId) {
  if (!userId) return;
  const channel = supabase.channel(meetingInviteTopic(userId), { config: { private: true, broadcast: { self: false } } });
  await new Promise((resolve) => {
    const timeout = window.setTimeout(resolve, 2500);
    channel.subscribe((state) => {
      if (state === 'SUBSCRIBED' || state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
        window.clearTimeout(timeout);
        resolve();
      }
    });
  });
  await channel.send({ type: 'broadcast', event: 'cancel-call', payload: { meetingId } });
  window.setTimeout(() => { void supabase.removeChannel(channel); }, 400);
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'The request could not be completed');
  return body;
}

export default function AdminMeetings({ accessToken, currentUser, isMainAdmin, activeMeeting, onMeetingChange, onNotice }) {
  const [view, setView] = useState('new');
  const [title, setTitle] = useState('VikaTech project meeting');
  const [scheduledAt, setScheduledAt] = useState(() => localDateTimeValue(new Date(Date.now() + 30 * 60_000)));
  const [people, setPeople] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [scheduleInviteEmails, setScheduleInviteEmails] = useState(() => new Set());
  const [inviteStatuses, setInviteStatuses] = useState({});
  const [loadingPeople, setLoadingPeople] = useState(true);
  const [loadingMeetings, setLoadingMeetings] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [peopleError, setPeopleError] = useState('');
  const [meetingError, setMeetingError] = useState('');
  const [copied, setCopied] = useState(false);
  const callTimersRef = useRef(new Map());

  const invitees = useMemo(
    () => people.filter((person) => person.email.toLowerCase() !== currentUser.email.toLowerCase()),
    [people, currentUser.email],
  );

  const loadTeam = useCallback(async () => {
    if (!accessToken) return;
    setLoadingPeople(true);
    setPeopleError('');
    try {
      const result = await requestJson('/api/admin/meet', { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
      setPeople(result.people || []);
    } catch (error) {
      setPeopleError(error.message || 'Could not load the admin team');
    } finally {
      setLoadingPeople(false);
    }
  }, [accessToken]);

  const loadMeetings = useCallback(async () => {
    if (!accessToken) return;
    setLoadingMeetings(true);
    setMeetingError('');
    try {
      const result = await requestJson('/api/admin/meetings', { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
      setMeetings(result.meetings || []);
    } catch (error) {
      setMeetingError(error.message || 'Could not load meetings');
    } finally {
      setLoadingMeetings(false);
    }
  }, [accessToken]);

  useEffect(() => { void loadTeam(); void loadMeetings(); }, [loadTeam, loadMeetings]);
  useEffect(() => {
    const timer = window.setInterval(() => { void loadMeetings(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [loadMeetings]);
  useEffect(() => () => {
    for (const timer of callTimersRef.current.values()) window.clearTimeout(timer);
    callTimersRef.current.clear();
  }, []);
  useEffect(() => {
    setInviteStatuses({});
  }, [activeMeeting?.id]);

  useEffect(() => {
    if (!activeMeeting?.id || !(activeMeeting.isHost || activeMeeting.canManage)) return undefined;
    const channel = supabase
      .channel(meetingEventsTopic(activeMeeting.id), { config: { private: true, broadcast: { self: false } } })
      .on('broadcast', { event: 'call-status' }, ({ payload }) => {
        if (payload?.hostUserId !== currentUser.id || !payload?.userId) return;
        const person = people.find((item) => item.id === payload.userId);
        if (!person) return;
        if (payload.status === 'declined') {
          const timer = callTimersRef.current.get(person.email);
          if (timer) window.clearTimeout(timer);
          callTimersRef.current.delete(person.email);
          setInviteStatuses((current) => { const next = { ...current }; delete next[person.email]; return next; });
          onNotice?.(`${person.name} declined the call.`);
        } else if (payload.status === 'accepted') {
          const timer = callTimersRef.current.get(person.email);
          if (timer) window.clearTimeout(timer);
          callTimersRef.current.delete(person.email);
          setInviteStatuses((current) => ({ ...current, [person.email]: { ...current[person.email], userId: person.id, status: 'accepted' } }));
          onNotice?.(`${person.name} answered and is joining the room.`);
        }
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [activeMeeting?.id, activeMeeting?.isHost, currentUser.id, onNotice, people]);

  const openMeetingWindow = (url) => {
    const popup = window.open('about:blank', '_blank');
    if (!popup) return null;
    try {
      popup.opener = null;
      popup.document.title = 'Opening VikaTech meeting';
      popup.document.body.innerHTML = '<main style="font:16px system-ui;padding:32px;color:#26313d">Opening VikaTech meeting…</main>';
    } catch {}
    return popup;
  };

  const finishOpenWindow = (popup, url) => {
    if (popup && !popup.closed) popup.location.replace(url);
    else window.location.assign(url);
  };

  const startMeeting = async (popup = null) => {
    if (busyAction) { popup?.close(); return; }
    setBusyAction('start');
    setMeetingError('');
    try {
      const result = await requestJson('/api/admin/meetings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'start', title }),
      });
      const meeting = mapMeeting({ ...result.meeting, url: result.url }, currentUser, isMainAdmin);
      onMeetingChange(meeting);
      setMeetings((current) => [result.meeting, ...current.filter((item) => item.id !== result.meeting.id)]);
      setView('new');
      finishOpenWindow(popup, meeting.url);
      onNotice?.('Meeting opened in a new page. You can call teammates from this tab.');
    } catch (error) {
      popup?.close();
      setMeetingError(error.message || 'Could not start the meeting');
    } finally {
      setBusyAction('');
    }
  };

  const submitStartMeeting = (event) => {
    event.preventDefault();
    if (busyAction) return;
    void startMeeting(openMeetingWindow());
  };

  const toggleScheduleInvitee = (email) => {
    setScheduleInviteEmails((current) => {
      const next = new Set(current);
      if (next.has(email)) next.delete(email);
      else next.add(email);
      return next;
    });
  };

  const scheduleMeeting = async (event) => {
    event.preventDefault();
    if (busyAction) return;
    setBusyAction('schedule');
    setMeetingError('');
    try {
      const invitedCount = scheduleInviteEmails.size;
      const result = await requestJson('/api/admin/meetings', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'schedule', title, scheduledAt: new Date(scheduledAt).toISOString(), inviteEmails: [...scheduleInviteEmails] }),
      });
      setMeetings((current) => [result.meeting, ...current.filter((item) => item.id !== result.meeting.id)]);
      setScheduleInviteEmails(new Set());
      onNotice?.(result.emailSentCount
        ? `Meeting scheduled. ${result.emailSentCount} invitation email${result.emailSentCount === 1 ? '' : 's'} sent.`
        : invitedCount ? 'Meeting scheduled. Invitees can see it in the meeting history; email delivery needs SMTP settings.' : 'Meeting scheduled and added to history.');
    } catch (error) {
      setMeetingError(error.message || 'Could not schedule the meeting');
    } finally {
      setBusyAction('');
    }
  };

  const toggleInvite = async (person) => {
    if (!(activeMeeting?.isHost || activeMeeting?.canManage) || busyAction) return;
    if (inviteStatuses[person.email]) {
      const current = inviteStatuses[person.email];
      const timer = callTimersRef.current.get(person.email);
      if (timer) window.clearTimeout(timer);
      callTimersRef.current.delete(person.email);
      setInviteStatuses((value) => { const next = { ...value }; delete next[person.email]; return next; });
      if (current?.userId) await cancelInvite(current.userId, activeMeeting.id).catch(() => {});
      onNotice?.(`Call invite to ${person.name} was cancelled.`);
      return;
    }

    setInviteStatuses((value) => ({ ...value, [person.email]: { status: 'calling', userId: person.id || null } }));
    try {
      const result = await requestJson('/api/admin/meet', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: person.email, roomId: activeMeeting.id, roomUrl: activeMeeting.url, title: activeMeeting.title }),
      });

      const targetUserId = result.recipientUserId || person.id;
      if (targetUserId) {
        const expiresAt = result.expiresAt || new Date(Date.now() + RING_TIMEOUT_MS).toISOString();
        const remainingMs = Math.max(0, new Date(expiresAt).getTime() - Date.now());
        if (!remainingMs) throw new Error('The call invite expired before it could connect. Please call again.');
        const oldTimer = callTimersRef.current.get(person.email);
        if (oldTimer) window.clearTimeout(oldTimer);
        const timer = window.setTimeout(() => {
          setInviteStatuses((value) => { const next = { ...value }; delete next[person.email]; return next; });
          callTimersRef.current.delete(person.email);
          void cancelInvite(targetUserId, activeMeeting.id);
          onNotice?.(`No answer from ${person.name}. The call invite was cleared.`);
        }, remainingMs);
        callTimersRef.current.set(person.email, timer);
        await sendBroadcast(meetingInviteTopic(targetUserId), 'incoming-call', {
          callId: result.callId,
          toUserId: targetUserId,
          meeting: activeMeeting,
          from: { id: currentUser.id, name: currentUser.name || currentUser.email },
          expiresAt,
        }).catch(() => {});
        setInviteStatuses((value) => {
          if (['accepted', 'connected'].includes(value[person.email]?.status)) return value;
          return { ...value, [person.email]: { status: 'calling', userId: targetUserId } };
        });
        onNotice?.(`Calling ${person.name} in VikaTech.`);
      } else if (result.emailSent) {
        setInviteStatuses((value) => ({ ...value, [person.email]: { status: 'sent', userId: null } }));
        onNotice?.(`Call link emailed to ${person.email}.`);
      } else {
        setInviteStatuses((value) => { const next = { ...value }; delete next[person.email]; return next; });
        onNotice?.(`Could not reach ${person.name}. Copy the meeting link and share it directly.`);
      }
    } catch (error) {
      setInviteStatuses((value) => { const next = { ...value }; delete next[person.email]; return next; });
      onNotice?.(error.message || 'Could not call this team member');
    }
  };

  const onConnected = useCallback((connectedPeople) => {
    const connectedIds = new Set(connectedPeople.map((person) => person.id));
    for (const person of people) {
      if (!person.id || !connectedIds.has(person.id)) continue;
      const timer = callTimersRef.current.get(person.email);
      if (timer) window.clearTimeout(timer);
      callTimersRef.current.delete(person.email);
      setInviteStatuses((current) => current[person.email]?.status === 'connected' ? current : ({ ...current, [person.email]: { userId: person.id, status: 'connected' } }));
    }
  }, [people]);

  const copyMeetingLink = async (meeting) => {
    try {
      await navigator.clipboard.writeText(createMeetingUrl(meeting));
      setCopied(meeting.id);
      window.setTimeout(() => setCopied(false), 1800);
      onNotice?.('Meeting link copied.');
    } catch {
      onNotice?.('Could not copy automatically. Open the meeting page and copy its link.');
    }
  };

  const startScheduledMeeting = async (row) => {
    if (busyAction) return;
    const popup = openMeetingWindow();
    setBusyAction(`start-${row.id}`);
    setMeetingError('');
    try {
      const result = await requestJson(`/api/admin/meetings/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start' }),
      });
      const meeting = mapMeeting(result.meeting, currentUser, isMainAdmin);
      setMeetings((current) => [result.meeting, ...current.filter((item) => item.id !== result.meeting.id)]);
      if (meeting.canManage) onMeetingChange(meeting);
      finishOpenWindow(popup, meeting.url);
    } catch (error) {
      popup?.close();
      setMeetingError(error.message || 'Could not open this meeting');
    } finally {
      setBusyAction('');
    }
  };

  const cancelScheduledMeeting = async (row) => {
    if (busyAction || !canManageRow(row)) return;
    if (!window.confirm(`Cancel “${row.title}”? Invitees will no longer be able to join this scheduled meeting.`)) return;
    setBusyAction(`cancel-${row.id}`);
    setMeetingError('');
    try {
      const result = await requestJson(`/api/admin/meetings/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel' }),
      });
      setMeetings((current) => current.map((meeting) => meeting.id === row.id ? result.meeting : meeting));
      onNotice?.('Scheduled meeting cancelled.');
    } catch (error) {
      setMeetingError(error.message || 'Could not cancel this meeting');
    } finally {
      setBusyAction('');
    }
  };

  const activeInHistory = meetings.find((item) => item.id === activeMeeting?.id);
  const activeStillLive = activeMeeting?.status === 'live' && (!activeInHistory || activeInHistory.status === 'live');
  const canManageRow = (row) => row.host_user_id === currentUser.id || isMainAdmin;
  const scheduledMeetings = meetings.filter((meeting) => meeting.status === 'scheduled')
    .sort((a, b) => new Date(a.scheduled_at || 0).getTime() - new Date(b.scheduled_at || 0).getTime());

  const renderInviteSwitch = (person, checked, onChange, busy = false, caption) => (
    <div key={person.email} className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-background p-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/10 text-[11px] font-black text-accent">{initials(person.name, person.email)}</span>
      <div className="min-w-0 flex-1"><p className="truncate text-xs font-black text-text">{person.name}</p><p className="truncate text-[10px] text-text-muted">{caption || person.email}</p></div>
      <button type="button" role="switch" aria-checked={checked} aria-label={`${checked ? 'Remove' : 'Select'} ${person.email}`} onClick={onChange} className={`relative h-7 w-[52px] shrink-0 rounded-full border transition-colors ${checked ? 'border-emerald-600 bg-emerald-600' : 'border-border bg-border'}`}>
        <span className={`absolute top-1/2 flex h-[22px] w-[22px] -translate-y-1/2 items-center justify-center rounded-full bg-white shadow transition-all ${checked ? 'left-[calc(100%-26px)]' : 'left-[3px]'}`}>{busy ? <LoaderCircle size={13} className="animate-spin text-emerald-700" /> : checked ? <Check size={13} className="text-emerald-700" /> : null}</span>
      </button>
    </div>
  );

  return (
    <section className="space-y-5" aria-labelledby="admin-meetings-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-[10px] font-black uppercase tracking-[.2em] text-accent">VikaTech project</p><h2 id="admin-meetings-title" className="mt-1 flex items-center gap-2 text-xl font-black sm:text-2xl"><Video size={23} className="text-accent" /> Meetings</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-text-muted">Start a room in a separate page, call teammates, and keep your schedule and history here.</p></div>
        <button type="button" onClick={() => { void loadTeam(); void loadMeetings(); }} disabled={loadingPeople || loadingMeetings} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-bold text-text disabled:opacity-50"><RefreshCw size={14} className={loadingPeople || loadingMeetings ? 'animate-spin' : ''} /> Refresh</button>
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Meeting pages">
        {[['new', 'New meeting', Video], ['schedule', 'Schedule', CalendarDays], ['history', 'History', History]].map(([id, label, Icon]) => <button key={id} type="button" onClick={() => setView(id)} aria-current={view === id ? 'page' : undefined} className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-black transition ${view === id ? 'border-accent/30 bg-accent/10 text-accent' : 'border-border bg-card text-text-muted hover:text-text'}`}><Icon size={14} /> {label}</button>)}
      </nav>

      {(peopleError || meetingError) && <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-500/25 bg-red-500/[.06] p-3 text-xs text-red-700 dark:text-red-300"><AlertCircle size={15} className="mt-0.5 shrink-0" />{peopleError || meetingError}</p>}

      {activeStillLive && <article className="rounded-3xl border border-emerald-500/25 bg-card shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border bg-emerald-500/[.06] p-4 sm:p-5">
          <div className="min-w-0"><p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[.18em] text-emerald-700 dark:text-emerald-300"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> Active meeting</p><h3 className="mt-1 truncate text-base font-black text-text">{activeMeeting.title}</h3><p className="mt-1 text-[11px] text-text-muted">The video room is open in a separate page.</p></div>
          <div className="flex gap-2"><button type="button" onClick={() => void copyMeetingLink(activeMeeting)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-black text-text"><Copy size={14} />{copied === activeMeeting.id ? 'Copied' : 'Copy link'}</button><a href={activeMeeting.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-black text-white hover:bg-emerald-700"><ExternalLink size={14} /> Open room</a></div>
        </div>
        {activeMeeting.isHost && <div className="p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-sm font-black text-text">Call teammates</h4><p className="mt-1 text-[11px] leading-5 text-text-muted">Switch on a person to ring their VikaTech account. No answer resets the switch after 45 seconds.</p></div><span className="rounded-full border border-border bg-background px-2 py-1 text-[10px] font-black text-text-muted">{Object.keys(inviteStatuses).length}/{invitees.length}</span></div>
          {loadingPeople ? <p className="mt-4 inline-flex items-center gap-2 text-xs text-text-muted"><LoaderCircle size={14} className="animate-spin" /> Loading team</p> : invitees.length ? <div className="mt-3 grid gap-2 md:grid-cols-2">{invitees.map((person) => {
            const status = inviteStatuses[person.email];
            const busy = status?.status === 'calling';
            const label = status?.status === 'calling' ? 'Calling…' : status?.status === 'accepted' ? 'Answered · joining' : status?.status === 'connected' ? 'In the room' : status?.status === 'sent' ? 'Invite email sent' : person.email;
            return renderInviteSwitch(person, Boolean(status), () => void toggleInvite(person), busy, label);
          })}</div> : <p className="mt-4 rounded-xl border border-border bg-background p-3 text-xs text-text-muted">No other active admin team members are available.</p>}
        </div>}
      </article>}

      {view === 'new' && <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(280px,.9fr)]">
        <form onSubmit={submitStartMeeting} className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-7">
          <div className="flex items-start gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-accent"><Video size={20} /></span><div><h3 className="text-base font-black text-text sm:text-lg">Start a VikaTech meeting</h3><p className="mt-1 text-xs leading-5 text-text-muted">The video room opens in its own page. This admin tab stays available for call controls and history.</p></div></div>
          <div className="mt-6"><label htmlFor="vika-meeting-title" className="mb-1.5 block text-[10px] font-black uppercase tracking-wider text-text-muted">Meeting title</label><input id="vika-meeting-title" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold text-text outline-none transition focus:border-accent" placeholder="VikaTech project meeting" /></div>
          <button type="submit" disabled={Boolean(busyAction)} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-black text-[var(--btn-text)] shadow-sm transition hover:brightness-105 disabled:opacity-60">{busyAction === 'start' ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />} {busyAction === 'start' ? 'Creating room…' : 'Start and open meeting page'}</button>
        </form>
        <aside className="rounded-3xl border border-border bg-card-alt p-5 sm:p-6"><p className="text-[10px] font-black uppercase tracking-[.2em] text-text-muted">Call setup</p><ol className="mt-4 space-y-4">{[['Start a room', 'A short meeting link opens in a separate browser page.'], ['Call teammates', 'Use the switches above to ring your active admin team.'], ['Join together', 'Everyone can turn on their mic and camera in the meeting page.']].map(([heading, detail], index) => <li key={heading} className="flex gap-3"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-accent/25 bg-accent/10 text-[11px] font-black text-accent">{index + 1}</span><div><p className="text-xs font-black text-text">{heading}</p><p className="mt-1 text-[11px] leading-5 text-text-muted">{detail}</p></div></li>)}</ol><div className="mt-5 rounded-2xl border border-amber-500/25 bg-amber-500/[.06] p-3.5"><p className="flex items-center gap-2 text-xs font-black text-text"><ShieldCheck size={15} className="text-amber-600 dark:text-amber-300" /> Network note</p><p className="mt-1 text-[11px] leading-5 text-text-muted">Video uses peer-to-peer WebRTC. TURN improves restrictive networks; very large rooms need a media server.</p></div></aside>
      </div>}

      {view === 'schedule' && <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,.9fr)]">
        <form onSubmit={scheduleMeeting} className="rounded-3xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex items-start gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent"><CalendarDays size={18} /></span><div><h3 className="text-base font-black text-text">Schedule a project meeting</h3><p className="mt-1 text-xs leading-5 text-text-muted">Choose a time and select who should receive the invite.</p></div></div>
          <label htmlFor="vika-scheduled-title" className="mb-1.5 mt-5 block text-[10px] font-black uppercase tracking-wider text-text-muted">Meeting title</label><input id="vika-scheduled-title" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold text-text outline-none focus:border-accent" />
          <label htmlFor="vika-scheduled-at" className="mb-1.5 mt-4 block text-[10px] font-black uppercase tracking-wider text-text-muted">Date and time</label><input id="vika-scheduled-at" type="datetime-local" min={localDateTimeValue(new Date())} required value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} className="min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold text-text outline-none focus:border-accent" />
          <div className="mt-5 flex items-center justify-between gap-2"><h4 className="text-xs font-black text-text">Invite teammates</h4><span className="text-[10px] font-bold text-text-muted">{scheduleInviteEmails.size} selected</span></div>
          {loadingPeople ? <p className="mt-3 inline-flex items-center gap-2 text-xs text-text-muted"><LoaderCircle size={14} className="animate-spin" /> Loading team</p> : <div className="mt-3 grid gap-2 sm:grid-cols-2">{invitees.map((person) => renderInviteSwitch(person, scheduleInviteEmails.has(person.email), () => toggleScheduleInvitee(person.email)))}</div>}
          <button type="submit" disabled={Boolean(busyAction) || loadingPeople} className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-black text-[var(--btn-text)] disabled:opacity-60">{busyAction === 'schedule' ? <LoaderCircle size={15} className="animate-spin" /> : <CalendarDays size={15} />} {busyAction === 'schedule' ? 'Scheduling…' : 'Schedule meeting'}</button>
        </form>
        <aside className="rounded-3xl border border-border bg-card p-5 sm:p-6"><div className="flex items-center justify-between"><div><h3 className="text-sm font-black text-text">Upcoming meetings</h3><p className="mt-1 text-[11px] text-text-muted">Scheduled calls you can start in a separate page.</p></div><Clock3 size={18} className="text-accent" /></div>
          {loadingMeetings ? <p className="mt-4 text-xs text-text-muted">Loading schedule…</p> : scheduledMeetings.length ? <div className="mt-4 space-y-2">{scheduledMeetings.slice(0, 8).map((meeting) => <div key={meeting.id} className="rounded-xl border border-border bg-background p-3"><p className="truncate text-xs font-black text-text">{meeting.title}</p><p className="mt-1 text-[10px] text-text-muted">{formatMeetingTime(meeting.scheduled_at)}</p>{canManageRow(meeting) && <><button type="button" disabled={Boolean(busyAction)} onClick={() => void startScheduledMeeting(meeting)} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-accent/25 px-2.5 text-[10px] font-black text-accent disabled:opacity-50">{busyAction === `start-${meeting.id}` ? <LoaderCircle size={12} className="animate-spin" /> : <ExternalLink size={12} />} Start meeting</button><button type="button" disabled={Boolean(busyAction)} onClick={() => void cancelScheduledMeeting(meeting)} className="mt-2 inline-flex min-h-8 items-center gap-1 rounded-lg border border-red-500/25 px-2.5 text-[10px] font-black text-red-700 disabled:opacity-50 dark:text-red-300"><X size={12} /> Cancel</button></>}</div>)}</div> : <p className="mt-4 rounded-xl border border-border bg-background p-3 text-xs text-text-muted">No upcoming meetings scheduled.</p>}
        </aside>
      </div>}

      {view === 'history' && <section className="rounded-3xl border border-border bg-card p-4 shadow-sm sm:p-6"><div className="flex items-center justify-between gap-3"><div><h3 className="text-base font-black text-text">Meeting history</h3><p className="mt-1 text-xs text-text-muted">Scheduled, live, and completed VikaTech meetings.</p></div><span className="rounded-full border border-border bg-background px-2.5 py-1 text-[10px] font-black text-text-muted">{meetings.length}</span></div>
        {loadingMeetings ? <p className="mt-5 inline-flex items-center gap-2 text-xs text-text-muted"><LoaderCircle size={14} className="animate-spin" /> Loading meeting history</p> : meetings.length ? <div className="mt-4 divide-y divide-border">{meetings.map((meeting) => <article key={meeting.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h4 className="max-w-full truncate text-xs font-black text-text">{meeting.title}</h4><span className={`rounded-full border px-2 py-0.5 text-[9px] font-black ${meeting.status === 'live' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : meeting.status === 'scheduled' ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'border-border bg-background text-text-muted'}`}>{statusLabel(meeting.status)}</span></div><p className="mt-1 text-[10px] text-text-muted">{meeting.status === 'scheduled' ? formatMeetingTime(meeting.scheduled_at) : formatMeetingTime(meeting.started_at || meeting.created_at)} · Hosted by {meeting.host_name || meeting.host_email}</p></div>
          <div className="flex shrink-0 gap-2">{meeting.status === 'scheduled' && canManageRow(meeting) && <button type="button" disabled={Boolean(busyAction)} onClick={() => void startScheduledMeeting(meeting)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-accent px-2.5 text-[10px] font-black text-[var(--btn-text)] disabled:opacity-50">{busyAction === `start-${meeting.id}` ? <LoaderCircle size={12} className="animate-spin" /> : <ExternalLink size={12} />} Start</button>}{meeting.status === 'live' && <a href={createMeetingUrl(meeting)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-accent/25 px-2.5 text-[10px] font-black text-accent"><ExternalLink size={12} /> Open</a>}<button type="button" onClick={() => void copyMeetingLink(meeting)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[10px] font-black text-text-muted"><Copy size={12} />{copied === meeting.id ? 'Copied' : 'Link'}</button></div>
        </article>)}</div> : <p className="mt-5 rounded-xl border border-border bg-background p-4 text-xs text-text-muted">No meeting history yet. Start or schedule your first project meeting.</p>}
      </section>}
    </section>
  );
}
