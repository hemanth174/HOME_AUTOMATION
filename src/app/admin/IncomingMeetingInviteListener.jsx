'use client';

import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Phone, PhoneOff, Video } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { createMeetingUrl, meetingEventsTopic, meetingInviteTopic } from '@/lib/adminMeetings';

function sendCallStatus(meeting, user, status) {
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
            hostUserId: meeting.hostUserId || meeting.host_user_id,
          },
        }).finally(() => { window.clearTimeout(timeout); cleanup(); });
      } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
        window.clearTimeout(timeout);
        cleanup();
      }
    });
  });
}

export default function IncomingMeetingInviteListener({ user, activeMeetingId, onAccept, onCancelMeeting }) {
  const [invite, setInvite] = useState(null);
  const [answering, setAnswering] = useState('');
  const activeMeetingIdRef = useRef(activeMeetingId);
  const onCancelMeetingRef = useRef(onCancelMeeting);
  activeMeetingIdRef.current = activeMeetingId;
  onCancelMeetingRef.current = onCancelMeeting;

  useEffect(() => {
    if (!user?.id) return undefined;
    const channel = supabase
      .channel(meetingInviteTopic(user.id), { config: { private: true, broadcast: { self: false } } })
      .on('broadcast', { event: 'incoming-call' }, ({ payload }) => {
        if (!payload?.meeting?.id || payload.toUserId !== user.id) return;
        setInvite(payload);
      })
      .on('broadcast', { event: 'cancel-call' }, ({ payload }) => {
        setInvite((current) => current?.meeting?.id === payload?.meetingId ? null : current);
        if (payload?.meetingId && payload.meetingId === activeMeetingIdRef.current) onCancelMeetingRef.current?.();
      })
      .subscribe();

    return () => { void supabase.removeChannel(channel); };
  }, [user?.id]);

  useEffect(() => {
    if (!invite?.expiresAt) return undefined;
    const remaining = Math.max(0, new Date(invite.expiresAt).getTime() - Date.now());
    const timer = window.setTimeout(() => setInvite(null), remaining);
    return () => window.clearTimeout(timer);
  }, [invite]);

  if (!invite || !user) return null;

  const answer = async (accepted) => {
    setAnswering(accepted ? 'accept' : 'decline');
    const meeting = { ...invite.meeting, url: invite.meeting.url || createMeetingUrl(invite.meeting) };
    let meetingWindow = null;
    if (accepted) {
      meetingWindow = window.open(meeting.url, '_blank');
      if (meetingWindow) meetingWindow.opener = null;
    }
    await sendCallStatus(meeting, {
      id: user.id,
      email: user.email,
      name: user.user_metadata?.full_name || user.email,
    }, accepted ? 'accepted' : 'declined');
    setInvite(null);
    setAnswering('');
    if (accepted) {
      onAccept(meeting);
      if (!meetingWindow) window.location.assign(meeting.url);
    }
  };

  return (
    <div className="vt-desktop-drawer fixed inset-0 z-[120] flex items-end justify-center bg-black/65 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="incoming-meeting-title" className="vt-desktop-drawer-panel w-full max-w-md rounded-t-3xl border border-border bg-card p-5 text-text shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border sm:hidden" />
        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[.18em] text-emerald-600 dark:text-emerald-300"><span className="h-2 w-2 animate-ping rounded-full bg-emerald-500" /> Incoming VikaTech call</div>
        <div className="mt-4 flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent"><Video size={23} /></span>
          <div className="min-w-0"><h2 id="incoming-meeting-title" className="break-words text-base font-black">{invite.meeting.title}</h2><p className="mt-1 text-xs text-text-muted">{invite.meeting.hostName || 'A VikaTech admin'} is calling you.</p></div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2">
          <button type="button" disabled={Boolean(answering)} onClick={() => void answer(false)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border text-xs font-black text-text-muted hover:bg-background disabled:opacity-60">{answering === 'decline' ? <LoaderCircle size={16} className="animate-spin" /> : <PhoneOff size={16} />} Decline</button>
          <button type="button" disabled={Boolean(answering)} onClick={() => void answer(true)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-xs font-black text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60">{answering === 'accept' ? <LoaderCircle size={16} className="animate-spin" /> : <Phone size={16} />} Answer call</button>
        </div>
        <p className="mt-3 text-center text-[10px] text-text-muted">Your microphone and camera stay off until you join the room.</p>
      </section>
    </div>
  );
}
