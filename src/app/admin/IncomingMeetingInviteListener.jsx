'use client';

import { useEffect, useRef, useState } from 'react';
import { CalendarDays, LoaderCircle, Phone, PhoneOff, Video } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { createMeetingUrl, meetingEventsTopic, meetingInviteTopic } from '@/lib/adminMeetings';
import { playNotificationTone } from '@/lib/browserNotifications';
import { showMeetingSystemNotification } from '@/lib/meetingNotifications';

function sendCallStatus(meeting, user, status, callerUserId) {
  if (!meeting?.id || !user?.id) return Promise.resolve();
  const channel = supabase.channel(meetingEventsTopic(meeting.id), { config: { private: true, broadcast: { self: false } } });
  return new Promise((resolve) => {
    const cleanup = () => { void supabase.removeChannel(channel); resolve(); };
    const timeout = window.setTimeout(cleanup, 3000);
    channel.subscribe((state) => {
      if (state === 'SUBSCRIBED') {
        void channel.send({
          type: 'broadcast',
          event: 'call-status',
          payload: {
            status,
            userId: user.id,
            email: user.email,
            name: user.name,
            hostUserId: callerUserId || meeting.hostUserId || meeting.host_user_id,
          },
        }).catch(() => {}).finally(() => { window.clearTimeout(timeout); cleanup(); });
      } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
        window.clearTimeout(timeout);
        cleanup();
      }
    });
  });
}

export default function IncomingMeetingInviteListener({ user, onAccept }) {
  const [invite, setInvite] = useState(null);
  const [answering, setAnswering] = useState('');
  const seenNotifications = useRef(new Set());

  useEffect(() => {
    if (!user?.id) return undefined;
    let active = true;
    const receive = (payload, dedupeKey = '') => {
      const meeting = payload?.meeting;
      const kind = payload?.kind || 'incoming_call';
      if (!meeting?.id || !['incoming_call', 'meeting_started'].includes(kind)) return;
      if (kind === 'incoming_call' && payload.toUserId && payload.toUserId !== user.id) return;
      const expiresAt = payload.expiresAt ? new Date(payload.expiresAt).getTime() : null;
      if (kind === 'incoming_call' && Number.isFinite(expiresAt) && expiresAt <= Date.now()) return;
      const noticeId = payload.callId || dedupeKey || `${kind}:${meeting.id}`;
      if (seenNotifications.current.has(noticeId)) return;
      seenNotifications.current.add(noticeId);
      if (seenNotifications.current.size > 200) seenNotifications.current.clear();

      const meetingWithUrl = { ...meeting, url: meeting.url || createMeetingUrl(meeting) };
      const nextInvite = { ...payload, kind, meeting: meetingWithUrl, expiresAt: payload.expiresAt || null };
      const systemTag = dedupeKey || (kind === 'incoming_call' ? `meeting-call:${noticeId}` : `meeting-started:${meeting.id}`);
      setInvite(nextInvite);
      if (kind === 'incoming_call') playNotificationTone();
      if (document.visibilityState !== 'visible') {
        void showMeetingSystemNotification({
          title: kind === 'incoming_call' ? `${payload.from?.name || meeting.hostName || 'VikaTech'} is calling` : `${meeting.title || 'VikaTech meeting'} has started`,
          body: kind === 'incoming_call' ? `Join ${meeting.title || 'the VikaTech meeting'}.` : 'Tap to join the live meeting.',
          tag: systemTag,
          url: meetingWithUrl.url,
        });
      }
    };

    const channel = supabase
      .channel(meetingInviteTopic(user.id), { config: { private: true, broadcast: { self: false } } })
      .on('broadcast', { event: 'incoming-call' }, ({ payload }) => {
        if (active) receive(payload, payload?.callId);
      })
      .on('broadcast', { event: 'cancel-call' }, ({ payload }) => {
        setInvite((current) => current?.kind === 'incoming_call' && current?.meeting?.id === payload?.meetingId ? null : current);
      })
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'user_notifications',
        filter: `user_id=eq.${user.id}`,
      }, ({ new: notification }) => {
        if (!active || !['meeting_call', 'meeting_started'].includes(notification?.type)) return;
        const data = notification.data || {};
        receive({ ...data, kind: data.kind || (notification.type === 'meeting_started' ? 'meeting_started' : 'incoming_call') }, notification.dedupe_key);
      })
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!invite?.expiresAt || invite.kind !== 'incoming_call') return undefined;
    const remaining = Math.max(0, new Date(invite.expiresAt).getTime() - Date.now());
    const timer = window.setTimeout(() => setInvite(null), remaining);
    return () => window.clearTimeout(timer);
  }, [invite]);

  if (!invite || !user) return null;

  const isIncomingCall = invite.kind === 'incoming_call';
  const answer = async (accepted) => {
    setAnswering(accepted ? 'accept' : 'decline');
    const meeting = { ...invite.meeting, url: invite.meeting.url || createMeetingUrl(invite.meeting) };
    if (isIncomingCall) {
      await sendCallStatus(meeting, {
        id: user.id,
        email: user.email,
        name: user.user_metadata?.full_name || user.email,
      }, accepted ? 'accepted' : 'declined', invite.from?.id || meeting.hostUserId || meeting.host_user_id);
    }
    setInvite(null);
    setAnswering('');
    if (accepted) {
      onAccept?.(meeting);
      window.location.assign(meeting.url);
    }
  };

  return (
    <div className="vt-desktop-drawer fixed inset-0 z-[120] flex items-end justify-center bg-black/65 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="incoming-meeting-title" className="vt-desktop-drawer-panel w-full max-w-md rounded-t-3xl border border-border bg-card p-5 text-text shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border sm:hidden" />
        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[.18em] text-emerald-600 dark:text-emerald-300"><span className="h-2 w-2 animate-ping rounded-full bg-emerald-500" /> {isIncomingCall ? 'Incoming VikaTech call' : 'Meeting started'}</div>
        <div className="mt-4 flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent">{isIncomingCall ? <Video size={23} /> : <CalendarDays size={23} />}</span>
          <div className="min-w-0"><h2 id="incoming-meeting-title" className="break-words text-base font-black">{invite.meeting.title || 'VikaTech project meeting'}</h2><p className="mt-1 text-xs text-text-muted">{isIncomingCall ? `${invite.from?.name || invite.meeting.hostName || 'A VikaTech admin'} is calling you.` : `${invite.meeting.hostName || 'The host'} started the scheduled meeting.`}</p></div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button type="button" disabled={Boolean(answering)} onClick={() => void answer(false)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border text-xs font-black text-text-muted hover:bg-background disabled:opacity-60">{answering === 'decline' ? <LoaderCircle size={16} className="animate-spin" /> : isIncomingCall ? <PhoneOff size={16} /> : null}{isIncomingCall ? 'Decline' : 'Later'}</button>
          <button type="button" disabled={Boolean(answering)} onClick={() => void answer(true)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60">{answering === 'accept' ? <LoaderCircle size={16} className="animate-spin" /> : isIncomingCall ? <Phone size={16} /> : <Video size={16} />}{isIncomingCall ? 'Answer call' : 'Join meeting'}</button>
        </div>
        {isIncomingCall && <p className="mt-3 text-center text-[10px] text-text-muted">Your microphone and camera stay off until you join the room.</p>}
      </section>
    </div>
  );
}
