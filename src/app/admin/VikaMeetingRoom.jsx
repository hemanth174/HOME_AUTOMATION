'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  Check,
  Copy,
  Download,
  FileText,
  Hand,
  LoaderCircle,
  Mic,
  MicOff,
  MessageCircle,
  MonitorUp,
  Paperclip,
  Phone,
  PhoneOff,
  Send,
  Smile,
  Users,
  Video,
  VideoOff,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { meetingRtcTopic } from '@/lib/adminMeetings';
import MeetingBackSelect from '@/app/meeting/MeetingBackSelect';

const MAX_SHARED_FILE_BYTES = 8 * 1024 * 1024;
const FILE_CHUNK_BYTES = 12 * 1024;
const DEFAULT_AVATAR_ID = '1f9d1';
const CAMERA_VIDEO_CONSTRAINTS = {
  width: { ideal: 1920, max: 1920 },
  height: { ideal: 1080, max: 1080 },
  frameRate: { ideal: 30, max: 30 },
};
const SCREEN_VIDEO_CONSTRAINTS = {
  width: { ideal: 1920, max: 1920 },
  height: { ideal: 1080, max: 1080 },
  frameRate: { ideal: 15, max: 15 },
};
const MEETING_AVATARS = [
  { id: '1f9d1', label: 'Person' },
  { id: '1f916', label: 'Robot' },
  { id: '1f431', label: 'Cat' },
  { id: '1f436', label: 'Dog' },
  { id: '1f98a', label: 'Fox' },
  { id: '1f680', label: 'Rocket' },
  { id: '1f984', label: 'Unicorn' },
  { id: '1f3c6', label: 'Trophy' },
];
const MEETING_REACTIONS = [
  { id: '1f44d', label: 'Like' },
  { id: '1f44f', label: 'Clap' },
  { id: '2764', label: 'Heart' },
  { id: '1f602', label: 'Laugh' },
  { id: '1f62e', label: 'Wow' },
  { id: '1f525', label: 'Fire' },
];
const VALID_AVATAR_IDS = new Set(MEETING_AVATARS.map(({ id }) => id));
const VALID_REACTION_IDS = new Set(MEETING_REACTIONS.map(({ id }) => id));

function AvatarImage({ id, size = 32, className = '' }) {
  const safeId = VALID_AVATAR_IDS.has(id) ? id : DEFAULT_AVATAR_ID;
  return <Image src={`/meeting/avatars/${safeId}.svg`} width={size} height={size} unoptimized alt="" aria-hidden="true" className={className} />;
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function sendData(dataChannel, payload) {
  if (dataChannel?.readyState !== 'open') return false;
  const drainDeadline = Date.now() + 10_000;
  while (dataChannel.readyState === 'open' && dataChannel.bufferedAmount > 512 * 1024 && Date.now() < drainDeadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 40));
  }
  if (dataChannel.readyState !== 'open') return false;
  if (dataChannel.bufferedAmount > 512 * 1024) return false;
  dataChannel.send(JSON.stringify(payload));
  return true;
}

function rtcConfiguration(iceServers) {
  return { iceServers };
}

async function setVideoSenderShareLimits(sender, sharing) {
  try {
    const parameters = sender.getParameters();
    if (!parameters.encodings?.length) parameters.encodings = [{}];
    const encoding = parameters.encodings[0];
    encoding.maxBitrate = sharing ? 5_000_000 : 4_000_000;
    encoding.maxFramerate = sharing ? 15 : 30;
    parameters.degradationPreference = 'balanced';
    await sender.setParameters(parameters);
  } catch {}
}

function useSpeakingIndicator(stream, audioEnabled) {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    const tracks = stream?.getAudioTracks().filter((track) => track.readyState === 'live') || [];
    if (!audioEnabled || tracks.length === 0) {
      setSpeaking(false);
      return undefined;
    }

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return undefined;
    let audioContext;
    let source;
    let analyser;
    let silentGain;
    let sampleTimer = 0;
    let disposed = false;
    let activeUntil = 0;

    try {
      audioContext = new AudioContextClass();
      source = audioContext.createMediaStreamSource(new MediaStream(tracks));
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      silentGain = audioContext.createGain();
      silentGain.gain.value = 0;
      source.connect(analyser);
      analyser.connect(silentGain);
      silentGain.connect(audioContext.destination);
      const samples = new Uint8Array(analyser.fftSize);

      const sampleAudio = () => {
        if (disposed) return;
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) {
          const amplitude = (sample - 128) / 128;
          energy += amplitude * amplitude;
        }
        const now = performance.now();
        if (Math.sqrt(energy / samples.length) > 0.045) activeUntil = now + 300;
        const next = now < activeUntil;
        setSpeaking((current) => current === next ? current : next);
      };

      void audioContext.resume().catch(() => {});
      sampleAudio();
      sampleTimer = window.setInterval(sampleAudio, 160);
    } catch {
      setSpeaking(false);
      return undefined;
    }

    return () => {
      disposed = true;
      window.clearInterval(sampleTimer);
      source?.disconnect();
      analyser?.disconnect();
      silentGain?.disconnect();
      if (audioContext?.state !== 'closed') void audioContext?.close().catch(() => {});
    };
  }, [audioEnabled, stream]);

  return speaking;
}

function VideoFeed({ stream, muted = false, volume = 1, audioEnabled = true, label, avatarId, reactionEvents = [], cameraOff = false, fullScreen = false, compact = false, screenShare = false, handRaised = false, className = '' }) {
  const videoRef = useRef(null);
  const speaking = useSpeakingIndicator(stream, audioEnabled);
  useEffect(() => {
    if (videoRef.current && videoRef.current.srcObject !== stream) videoRef.current.srcObject = stream || null;
  }, [stream]);
  useEffect(() => {
    if (videoRef.current) videoRef.current.volume = Math.max(0, Math.min(1, volume));
  }, [stream, volume]);

  return (
    <div className={`relative flex min-w-0 items-center justify-center overflow-hidden border border-slate-200 bg-slate-200 transition-[border-color,box-shadow,transform] duration-300 ease-out dark:border-white/10 dark:bg-[#202630] ${speaking ? 'border-emerald-400 shadow-[0_0_0_2px_rgba(52,211,153,0.5)]' : ''} ${compact ? 'aspect-video min-h-[84px] w-36 flex-none rounded-xl sm:min-h-[104px] lg:w-full' : fullScreen ? 'h-full min-h-0 rounded-xl sm:rounded-2xl' : 'aspect-video min-h-[180px] rounded-2xl'} ${className}`}>
      {stream && <video ref={videoRef} autoPlay playsInline muted={muted} className={`absolute inset-0 h-full w-full ${screenShare ? 'object-contain bg-[#0b0d10]' : 'object-cover'} transition-opacity ${cameraOff ? 'opacity-0' : 'opacity-100'}`} />}
      {(!stream || cameraOff) && <div className={`relative flex h-16 w-16 items-center justify-center rounded-full bg-slate-300 text-xl font-black text-slate-700 transition-[box-shadow,transform] duration-300 dark:bg-white/10 dark:text-white ${speaking ? 'scale-105 animate-pulse ring-4 ring-emerald-400/70 shadow-[0_0_30px_rgba(52,211,153,0.45)]' : ''}`}>
        {speaking && <span className="absolute -inset-2 rounded-full border-2 border-emerald-400/70 animate-ping" />}
        <AvatarImage id={avatarId} size={64} className="relative z-10 h-16 w-16" />
      </div>}
      {reactionEvents.slice(-6).map((reaction) => VALID_REACTION_IDS.has(reaction.reactionId) && <span key={reaction.id} className={`pointer-events-none absolute bottom-7 z-20 flex items-center justify-center rounded-full bg-black/35 p-1.5 shadow-lg backdrop-blur-sm meeting-reaction-rise ${compact ? 'h-9 w-9' : 'h-12 w-12'}`} style={{ left: `${reaction.offset}%` }}><Image src={`/meeting/reactions/${reaction.reactionId}.svg`} width={compact ? 28 : 40} height={compact ? 28 : 40} unoptimized alt="" aria-hidden="true" /></span>)}
      {handRaised && <span aria-label={`${label} raised a hand`} title="Raised hand" className="absolute left-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-amber-200/80 bg-amber-100/95 px-2.5 py-1.5 text-[10px] font-black text-amber-950 shadow-lg backdrop-blur dark:border-amber-200/20 dark:bg-[#4a3920]/95 dark:text-amber-100"><Hand size={14} aria-hidden="true" /><span>Raised hand</span></span>}
      <span className="absolute bottom-3 left-3 max-w-[calc(100%-24px)] truncate rounded-lg bg-black/55 px-2.5 py-1.5 text-[11px] font-bold text-white backdrop-blur">{label}</span>
      {speaking && <span aria-label="Speaking" title="Speaking" className="absolute right-3 top-3 z-10 flex h-7 items-end gap-1 rounded-full bg-black/55 px-2 py-1.5 backdrop-blur">
        <span className="h-2 w-1 animate-pulse rounded-full bg-emerald-300" />
        <span className="h-3 w-1 animate-pulse rounded-full bg-emerald-300 [animation-delay:-180ms]" />
        <span className="h-1.5 w-1 animate-pulse rounded-full bg-emerald-300 [animation-delay:-360ms]" />
      </span>}
    </div>
  );
}

function initials(name, email) {
  const words = (name || email || 'VT').trim().split(/[\s._-]+/).filter(Boolean);
  return `${words[0]?.[0] || 'V'}${words[1]?.[0] || ''}`.toUpperCase();
}

function formatMessageTime(value) {
  return new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function formatFileSize(size) {
  return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export default function VikaMeetingRoom({
  meeting,
  currentUser,
  accessToken,
  isHost,
  canManage = isHost,
  invitees,
  inviteStatuses,
  onInvite,
  onConnected,
  onLeave,
  onEnd,
  onEndComplete,
  onNotice,
  onCopyLink,
  inviteesLoading = false,
  fullScreen = false,
}) {
  const [localStream, setLocalStream] = useState(null);
  const [remoteFeeds, setRemoteFeeds] = useState({});
  const [remotePeople, setRemotePeople] = useState([]);
  const [remoteCameraStates, setRemoteCameraStates] = useState({});
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [callMode, setCallMode] = useState('video');
  const [cameraPending, setCameraPending] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [screenShareAvailable, setScreenShareAvailable] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [avatarId, setAvatarId] = useState(DEFAULT_AVATAR_ID);
  const [avatarLoaded, setAvatarLoaded] = useState(false);
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [audioControlsOpen, setAudioControlsOpen] = useState(false);
  const [outputVolume, setOutputVolume] = useState(1);
  const [reactionEventsByUser, setReactionEventsByUser] = useState({});
  const [raiseHandCards, setRaiseHandCards] = useState([]);
  const [sidePanel, setSidePanel] = useState('people');
  const [joining, setJoining] = useState(false);
  const [sharingPending, setSharingPending] = useState(false);
  const [sendingChat, setSendingChat] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [chatText, setChatText] = useState('');
  const [messages, setMessages] = useState([]);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [iceServers, setIceServers] = useState([{ urls: 'stun:stun.l.google.com:19302' }]);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const channelRef = useRef(null);
  const panelDragStartRef = useRef(0);
  const roomSectionRef = useRef(null);
  const audioControlsRef = useRef(null);
  const lastVideoTapRef = useRef(0);
  const fullscreenToggleAtRef = useRef(0);
  const connectionsRef = useRef(new Map());
  const transfersRef = useRef(new Map());
  const attachmentUrlsRef = useRef(new Set());
  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const cameraTrackRef = useRef(null);
  const screenTrackRef = useRef(null);
  const nativeScreenCaptureRef = useRef(null);
  const canManageRef = useRef(canManage);
  const cameraEnabledRef = useRef(cameraEnabled);
  const sharingScreenRef = useRef(sharingScreen);
  const avatarIdRef = useRef(avatarId);
  const reactionTimersRef = useRef(new Map());
  const showReactionRef = useRef(null);
  const raiseHandCardsRef = useRef([]);
  const raiseHandTimersRef = useRef(new Map());
  const raiseHandAudioRef = useRef(null);
  const showRaiseHandRef = useRef(null);
  const localStreamRef = useRef(null);
  const micEnabledRef = useRef(micEnabled);
  const handRaisedRef = useRef(handRaised);
  const onConnectedRef = useRef(onConnected);
  const onLeaveRef = useRef(onLeave);

  const toggleRoomFullscreen = async () => {
    const now = Date.now();
    if (now - fullscreenToggleAtRef.current < 300) return;
    fullscreenToggleAtRef.current = now;
    const roomElement = roomSectionRef.current;
    try {
      if (document.fullscreenElement === roomElement) {
        await document.exitFullscreen?.();
        return;
      }
      const requestFullscreen = roomElement?.requestFullscreen || roomElement?.webkitRequestFullscreen;
      if (!requestFullscreen) throw new Error('Fullscreen is not available in this browser.');
      await requestFullscreen.call(roomElement);
    } catch (failure) {
      setError(failure.message || 'Fullscreen could not be opened.');
    }
  };

  const handleVideoTouchEnd = (event) => {
    const now = Date.now();
    if (now - lastVideoTapRef.current < 360) {
      event.preventDefault();
      lastVideoTapRef.current = 0;
      void toggleRoomFullscreen();
      return;
    }
    lastVideoTapRef.current = now;
  };

  useEffect(() => { canManageRef.current = canManage; }, [canManage]);
  useEffect(() => {
    if (!audioControlsOpen) return undefined;
    const closeOnOutsidePointer = (event) => {
      if (!audioControlsRef.current?.contains(event.target)) setAudioControlsOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setAudioControlsOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [audioControlsOpen]);
  useEffect(() => { cameraEnabledRef.current = cameraEnabled; }, [cameraEnabled]);
  useEffect(() => { sharingScreenRef.current = sharingScreen; }, [sharingScreen]);
  useEffect(() => { avatarIdRef.current = avatarId; }, [avatarId]);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('vikatech-meeting-avatar');
      if (VALID_AVATAR_IDS.has(saved)) setAvatarId(saved);
    } catch {}
    setAvatarLoaded(true);
  }, []);
  useEffect(() => {
    if (!avatarLoaded) return;
    try { window.localStorage.setItem('vikatech-meeting-avatar', avatarId); } catch {}
  }, [avatarId, avatarLoaded]);
  showReactionRef.current = (userId, reactionId, eventId) => {
    if (!userId || !VALID_REACTION_IDS.has(reactionId)) return;
    const reactionEventId = String(eventId || `${userId}-${Date.now()}-${Math.random()}`);
    const reactionEvent = { id: reactionEventId, reactionId, offset: 18 + Math.random() * 64 };
    setReactionEventsByUser((current) => ({
      ...current,
      [userId]: [...(current[userId] || []), reactionEvent].slice(-6),
    }));
    const timer = window.setTimeout(() => {
      setReactionEventsByUser((current) => {
        const remaining = (current[userId] || []).filter((item) => item.id !== reactionEventId);
        const next = { ...current };
        if (remaining.length) next[userId] = remaining;
        else delete next[userId];
        return next;
      });
      reactionTimersRef.current.delete(reactionEventId);
    }, 2200);
    reactionTimersRef.current.set(reactionEventId, timer);
  };
  showRaiseHandRef.current = (payload) => {
    if (!payload?.from) return;
    const cardId = String(payload.id || `${payload.from}-${Date.now()}-${Math.random()}`);
    const card = {
      id: cardId,
      name: String(payload.name || 'A participant').slice(0, 80),
    };
    const nextCards = [...raiseHandCardsRef.current, card];
    const removedCards = nextCards.splice(0, Math.max(0, nextCards.length - 4));
    for (const removed of removedCards) {
      const timer = raiseHandTimersRef.current.get(removed.id);
      if (timer) window.clearTimeout(timer);
      raiseHandTimersRef.current.delete(removed.id);
    }
    raiseHandCardsRef.current = nextCards;
    setRaiseHandCards(nextCards);

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      try {
        let audioContext = raiseHandAudioRef.current;
        if (!audioContext || audioContext.state === 'closed') {
          audioContext = new AudioContextClass();
          raiseHandAudioRef.current = audioContext;
        }
        const playChime = () => {
          if (audioContext.state !== 'running') return;
          const now = audioContext.currentTime;
          const oscillator = audioContext.createOscillator();
          const gain = audioContext.createGain();
          oscillator.type = 'sine';
          oscillator.frequency.setValueAtTime(740, now);
          oscillator.frequency.setValueAtTime(988, now + 0.11);
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.14, now + 0.015);
          gain.gain.setValueAtTime(0.14, now + 0.12);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
          oscillator.connect(gain);
          gain.connect(audioContext.destination);
          oscillator.start(now);
          oscillator.stop(now + 0.31);
        };
        if (audioContext.state === 'running') playChime();
        else void audioContext.resume().then(playChime).catch(() => {});
      } catch {}
    }

    const timer = window.setTimeout(() => {
      const remaining = raiseHandCardsRef.current.filter((item) => item.id !== cardId);
      raiseHandCardsRef.current = remaining;
      setRaiseHandCards(remaining);
      raiseHandTimersRef.current.delete(cardId);
    }, 3000);
    raiseHandTimersRef.current.set(cardId, timer);
  };
  localStreamRef.current = localStream;
  micEnabledRef.current = micEnabled;
  handRaisedRef.current = handRaised;
  onConnectedRef.current = onConnected;
  onLeaveRef.current = onLeave;

  useEffect(() => () => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraTrackRef.current?.stop();
    screenTrackRef.current?.stop();
    if (typeof window !== 'undefined' && nativeScreenCaptureRef.current) {
      const capture = nativeScreenCaptureRef.current;
      window.clearTimeout(capture.timeoutId);
      window.removeEventListener('vika-native-screen-frame', capture.onFrame);
      window.removeEventListener('vika-native-screen-error', capture.onError);
      window.removeEventListener('vika-native-screen-ended', capture.onEnded);
      window.VikaTechNative?.stopScreenCapture?.();
      nativeScreenCaptureRef.current = null;
    }
    for (const timer of reactionTimersRef.current.values()) window.clearTimeout(timer);
    reactionTimersRef.current.clear();
    for (const timer of raiseHandTimersRef.current.values()) window.clearTimeout(timer);
    raiseHandTimersRef.current.clear();
    void raiseHandAudioRef.current?.close().catch(() => {});
    for (const url of attachmentUrlsRef.current) URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const startMedia = async (withVideo = true) => {
    setJoining(true);
    setError('');
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        try {
          let audioContext = raiseHandAudioRef.current;
          if (!audioContext || audioContext.state === 'closed') {
            audioContext = new AudioContextClass();
            raiseHandAudioRef.current = audioContext;
          }
          if (audioContext.state !== 'running') await audioContext.resume().catch(() => {});
        } catch {}
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo ? CAMERA_VIDEO_CONSTRAINTS : false });
      try {
        const response = await fetch('/api/admin/meet/ice', { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'TURN relay credentials are unavailable; this call may only work on permissive networks.');
        if (Array.isArray(result.iceServers) && result.iceServers.length) setIceServers(result.iceServers);
        setTurnConfigured(Boolean(result.turnConfigured));
      } catch (failure) {
        setError(failure.message || 'TURN relay credentials are unavailable; cross-network calls may fail.');
      }
      cameraTrackRef.current = stream.getVideoTracks()[0] || null;
      localStreamRef.current = stream;
      setLocalStream(stream);
      setCameraEnabled(Boolean(cameraTrackRef.current));
      cameraEnabledRef.current = Boolean(cameraTrackRef.current);
      setCallMode(cameraTrackRef.current ? 'video' : 'audio');
      const hasEnabledMic = stream.getAudioTracks().some((track) => track.enabled);
      micEnabledRef.current = hasEnabledMic;
      setMicEnabled(hasEnabledMic);
    } catch (failure) {
      setError(failure.name === 'NotAllowedError' ? 'Allow microphone and camera access to join this call.' : failure.message || 'Could not start your camera and microphone.');
    } finally {
      setJoining(false);
    }
  };

  const hasLocalStream = Boolean(localStream);
  useEffect(() => {
    if (!hasLocalStream || !currentUser?.id) return undefined;
    let live = true;
    const topic = meetingRtcTopic(meeting.id);
    const channel = supabase.channel(topic, {
      config: { private: true, presence: { key: String(currentUser.id) }, broadcast: { self: false } },
    });
    channelRef.current = channel;

    const sendSignal = (to, signal) => channel.send({
      type: 'broadcast',
      event: 'signal',
      payload: { from: String(currentUser.id), to: String(to), name: currentUser.name, ...signal },
    });

    const connectionFailureMessage = () => turnConfigured
      ? 'Meeting connection failed after a relay retry. Check both networks or the TURN service status.'
      : 'Meeting connection failed: configure Cloudflare TURN_KEY_ID and TURN_KEY_API_TOKEN on Vercel, or TURN_URL and TURN_SECRET for self-hosted TURN.';

    const restartIce = async (remoteId, record) => {
      if (!live || !record || record.restartAttempts >= 1) {
        if (live) setError(connectionFailureMessage());
        return;
      }
      record.restartAttempts += 1;
      setError('Meeting connection interrupted. Trying one network reconnect…');
      try {
        const offer = await record.pc.createOffer({ iceRestart: true });
        await record.pc.setLocalDescription(offer);
        await sendSignal(remoteId, { description: record.pc.localDescription });
      } catch {
        if (live) setError(connectionFailureMessage());
      }
    };

    const attachDataChannel = (dataChannel, remoteId) => {
      const record = connectionsRef.current.get(remoteId);
      if (record) record.dataChannel = dataChannel;
      dataChannel.bufferedAmountLowThreshold = 256 * 1024;
      dataChannel.onmessage = (event) => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        if (payload?.type === 'chat' && payload.message?.id) {
          setMessages((current) => current.some((message) => message.id === payload.message.id) ? current : [...current, payload.message]);
          return;
        }
        if (payload?.type === 'file-start' && payload.id && payload.totalChunks > 0 && payload.totalChunks < 1000) {
          transfersRef.current.set(payload.id, { ...payload, chunks: new Array(payload.totalChunks), received: 0 });
          return;
        }
        if (payload?.type !== 'file-chunk' || !payload.id) return;
        const transfer = transfersRef.current.get(payload.id);
        if (!transfer || !Number.isInteger(payload.index) || payload.index < 0 || payload.index >= transfer.totalChunks || transfer.chunks[payload.index]) return;
        transfer.chunks[payload.index] = base64ToBytes(payload.data);
        transfer.received += 1;
        if (transfer.received !== transfer.totalChunks) return;
        const file = new Blob(transfer.chunks, { type: transfer.mime || 'application/octet-stream' });
        const url = URL.createObjectURL(file);
        attachmentUrlsRef.current.add(url);
        setMessages((current) => current.some((message) => message.id === transfer.id) ? current : [...current, {
          id: transfer.id,
          senderId: transfer.senderId,
          senderName: transfer.senderName,
          createdAt: transfer.createdAt,
          attachment: { name: transfer.name, type: transfer.mime, size: transfer.size, url },
        }]);
        transfersRef.current.delete(payload.id);
      };
      dataChannel.onclose = () => {
        const current = connectionsRef.current.get(remoteId);
        if (current?.dataChannel === dataChannel) current.dataChannel = null;
      };
    };

    const createPeer = (remoteId, remoteName, shouldOffer) => {
      const existing = connectionsRef.current.get(remoteId);
      if (existing && existing.pc.signalingState !== 'closed' && existing.pc.connectionState !== 'failed') return existing.pc;
      if (existing) existing.pc.close();

      const pc = new RTCPeerConnection(rtcConfiguration(iceServers));
      const record = { pc, remoteName, pendingCandidates: [], dataChannel: null, videoSender: null, restartAttempts: 0, restartRequests: 0 };
      connectionsRef.current.set(remoteId, record);
      const stream = localStreamRef.current;
      stream?.getAudioTracks().forEach((track) => pc.addTrack(track, stream));
      const localVideoTrack = screenTrackRef.current || cameraTrackRef.current;
      const videoTransceiver = localVideoTrack
        ? pc.addTransceiver(localVideoTrack, { direction: 'sendrecv', streams: stream ? [stream] : [] })
        : pc.addTransceiver('video', { direction: 'sendrecv' });
      record.videoSender = videoTransceiver.sender;
      void setVideoSenderShareLimits(record.videoSender, Boolean(screenTrackRef.current));
      pc.ondatachannel = (event) => attachDataChannel(event.channel, remoteId);
      pc.onicecandidate = (event) => {
        if (event.candidate) void sendSignal(remoteId, { candidate: event.candidate.toJSON() });
      };
      pc.ontrack = (event) => {
        const remoteStream = event.streams?.[0] || record.remoteStream || new MediaStream();
        record.remoteStream = remoteStream;
        if (!event.streams?.[0] && !remoteStream.getTracks().some((track) => track.id === event.track.id)) {
          remoteStream.addTrack(event.track);
        }
        setRemoteFeeds((current) => ({ ...current, [remoteId]: { stream: remoteStream, name: remoteName } }));
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          if (String(currentUser.id).localeCompare(remoteId) < 0) {
            void restartIce(remoteId, record);
          } else if (record.restartRequests < 1) {
            record.restartRequests += 1;
            setError('Meeting connection interrupted. Asking the other device to retry…');
            void sendSignal(remoteId, { iceRestartRequest: true }).catch(() => setError(connectionFailureMessage()));
          } else {
            setError(connectionFailureMessage());
          }
        }
        if (pc.connectionState === 'connected') {
          setError((current) => current.startsWith('Meeting connection') ? '' : current);
        }
        if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
          setRemoteFeeds((current) => { const next = { ...current }; delete next[remoteId]; return next; });
        }
      };

      if (shouldOffer) {
        attachDataChannel(pc.createDataChannel('vikatech-chat', { ordered: true }), remoteId);
        void (async () => {
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await sendSignal(remoteId, { description: pc.localDescription });
          } catch (failure) {
            if (live) setError(failure.message || 'Could not connect to a participant.');
          }
        })();
      }
      return pc;
    };

    const handleSignal = async ({ payload }) => {
      if (!live || payload?.to !== String(currentUser.id) || !payload.from) return;
      const state = channel.presenceState();
      const remotePresence = (state[payload.from] || [])[0];
      const pc = createPeer(payload.from, payload.name || remotePresence?.name || 'VikaTech teammate', false);
      const record = connectionsRef.current.get(payload.from);
      try {
        if (payload.iceRestartRequest) {
          if (String(currentUser.id).localeCompare(String(payload.from)) < 0) await restartIce(String(payload.from), record);
          return;
        }
        if (payload.description) {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.description));
          for (const candidate of record.pendingCandidates.splice(0)) await pc.addIceCandidate(candidate);
          if (payload.description.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await sendSignal(payload.from, { description: pc.localDescription });
          }
        }
        if (payload.candidate) {
          const candidate = new RTCIceCandidate(payload.candidate);
          if (pc.remoteDescription) await pc.addIceCandidate(candidate);
          else record.pendingCandidates.push(candidate);
        }
      } catch (failure) {
        if (live) setError(failure.message || 'The call connection could not be negotiated.');
      }
    };

    const syncPresence = () => {
      if (!live) return;
      const state = channel.presenceState();
      const people = Object.entries(state).flatMap(([key, presences]) => {
        const person = presences?.[0];
        const id = String(person?.userId || key);
        if (id === String(currentUser.id)) return [];
        return [{
          id,
          name: person?.name || 'VikaTech teammate',
          email: person?.email || '',
          avatarId: VALID_AVATAR_IDS.has(person?.avatarId) ? person.avatarId : DEFAULT_AVATAR_ID,
          micEnabled: person?.micEnabled !== false,
          cameraEnabled: person?.cameraEnabled !== false,
          sharingScreen: person?.sharingScreen === true,
          handRaised: person?.handRaised === true,
        }];
      });
      setRemoteCameraStates(Object.fromEntries(people.map((person) => [person.id, person.cameraEnabled])));
      setRemotePeople(people);
      onConnectedRef.current?.(people);

      const connectedIds = new Set(people.map((person) => person.id));
      for (const [peerId, record] of connectionsRef.current.entries()) {
        if (!connectedIds.has(peerId)) {
          record.pc.close();
          connectionsRef.current.delete(peerId);
          setRemoteFeeds((current) => { const next = { ...current }; delete next[peerId]; return next; });
        }
      }
      for (const person of people) {
        if (String(currentUser.id).localeCompare(person.id) < 0) createPeer(person.id, person.name, true);
      }
    };

    channel
      .on('broadcast', { event: 'signal' }, handleSignal)
      .on('broadcast', { event: 'media-state' }, ({ payload }) => {
        if (!payload?.from) return;
        const remoteId = String(payload.from);
        if (typeof payload.cameraEnabled === 'boolean') setRemoteCameraStates((current) => ({ ...current, [remoteId]: payload.cameraEnabled }));
        if (typeof payload.micEnabled === 'boolean') {
          setRemotePeople((current) => current.map((person) => person.id === remoteId ? { ...person, micEnabled: payload.micEnabled } : person));
        }
        if (typeof payload.sharingScreen === 'boolean') {
          setRemotePeople((current) => current.map((person) => person.id === remoteId ? { ...person, sharingScreen: payload.sharingScreen } : person));
        }
        if (typeof payload.handRaised === 'boolean') {
          setRemotePeople((current) => current.map((person) => person.id === remoteId ? { ...person, handRaised: payload.handRaised } : person));
        }
        if (VALID_AVATAR_IDS.has(payload.avatarId)) {
          setRemotePeople((current) => current.map((person) => person.id === remoteId ? { ...person, avatarId: payload.avatarId } : person));
        }
      })
      .on('broadcast', { event: 'mute-all' }, ({ payload }) => {
        if (!live || payload?.from === String(currentUser.id)) return;
        localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = false; });
        micEnabledRef.current = false;
        setMicEnabled(false);
        void channel.track({
          userId: String(currentUser.id),
          name: currentUser.name || currentUser.email,
          email: currentUser.email,
          avatarId: avatarIdRef.current,
          micEnabled: false,
          cameraEnabled: cameraEnabledRef.current,
          sharingScreen: sharingScreenRef.current,
          handRaised: handRaisedRef.current,
          joinedAt: new Date().toISOString(),
        });
        void channel.send({
          type: 'broadcast',
          event: 'media-state',
          payload: {
            from: String(currentUser.id),
            micEnabled: false,
            cameraEnabled: cameraEnabledRef.current,
            sharingScreen: sharingScreenRef.current,
            handRaised: handRaisedRef.current,
            avatarId: avatarIdRef.current,
          },
        });
        setError('The meeting host muted everyone. Turn your microphone back on when you are ready.');
      })
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        if (live && payload?.from && payload.from !== String(currentUser.id)) {
          showReactionRef.current?.(String(payload.from), payload.reactionId, payload.id);
        }
      })
      .on('broadcast', { event: 'raise-hand' }, ({ payload }) => {
        if (live && payload?.from) showRaiseHandRef.current?.(payload);
      })
      .on('broadcast', { event: 'room-ended' }, () => {
        if (live) {
          setError('The host ended this meeting.');
          window.setTimeout(() => onLeaveRef.current?.({ endedByHost: true }), 1200);
        }
      })
      .on('presence', { event: 'sync' }, syncPresence)
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && live) {
          await channel.track({
            userId: String(currentUser.id),
            name: currentUser.name || currentUser.email,
            email: currentUser.email,
            avatarId: avatarIdRef.current,
            micEnabled: micEnabledRef.current,
            cameraEnabled: cameraEnabledRef.current,
            sharingScreen: sharingScreenRef.current,
            handRaised: handRaisedRef.current,
            joinedAt: new Date().toISOString(),
          });
          syncPresence();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('Could not connect to VikaTech call signaling. Check the Supabase Realtime configuration.');
        }
      });

    return () => {
      live = false;
      void channel.untrack();
      for (const record of connectionsRef.current.values()) record.pc.close();
      connectionsRef.current.clear();
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [hasLocalStream, currentUser?.email, currentUser?.id, currentUser?.name, meeting.id, iceServers]);

  const toggleMic = () => {
    const next = !micEnabled;
    localStream?.getAudioTracks().forEach((track) => { track.enabled = next; });
    micEnabledRef.current = next;
    setMicEnabled(next);
    announceMediaState(cameraEnabledRef.current, sharingScreenRef.current);
  };

  const announceMediaState = (videoEnabled, isSharing = sharingScreenRef.current) => {
    const channel = channelRef.current;
    if (!channel) return;
    void channel.send({
      type: 'broadcast',
      event: 'media-state',
      payload: {
        from: String(currentUser.id),
        micEnabled: micEnabledRef.current,
        cameraEnabled: videoEnabled,
        sharingScreen: isSharing,
        handRaised: handRaisedRef.current,
        avatarId: avatarIdRef.current,
      },
    });
    void channel.track({
      userId: String(currentUser.id),
      name: currentUser.name || currentUser.email,
      email: currentUser.email,
      avatarId: avatarIdRef.current,
      micEnabled: micEnabledRef.current,
      cameraEnabled: videoEnabled,
      sharingScreen: isSharing,
      handRaised: handRaisedRef.current,
      joinedAt: new Date().toISOString(),
    });
  };

  const toggleCamera = async () => {
    if (!localStream || cameraPending) return;
    setCameraPending(true);
    setError('');
    let newlyRequestedTrack = null;
    try {
      const currentCamera = cameraTrackRef.current;
      const audioTracks = (localStreamRef.current || localStream).getAudioTracks();
      if (currentCamera) {
        if (!sharingScreen) {
          await Promise.allSettled([...connectionsRef.current.values()].map((record) => record.videoSender?.replaceTrack(null)));
        }
        cameraTrackRef.current = null;
        currentCamera.stop();
        const activeVideo = sharingScreen ? screenTrackRef.current : null;
        const nextStream = new MediaStream([...audioTracks, ...(activeVideo ? [activeVideo] : [])]);
        localStreamRef.current = nextStream;
        setLocalStream(nextStream);
        setCameraEnabled(false);
        cameraEnabledRef.current = false;
        announceMediaState(false, sharingScreen);
        return;
      }

      const cameraStream = await navigator.mediaDevices.getUserMedia({ video: CAMERA_VIDEO_CONSTRAINTS, audio: false });
      const nextCamera = cameraStream.getVideoTracks()[0];
      newlyRequestedTrack = nextCamera;
      if (!nextCamera) throw new Error('No camera was returned by the browser.');
      if (!sharingScreen) {
        await Promise.all([...connectionsRef.current.values()].map((record) => record.videoSender?.replaceTrack(nextCamera)));
        await Promise.all([...connectionsRef.current.values()].map((record) => record.videoSender ? setVideoSenderShareLimits(record.videoSender, false) : undefined));
      }
      cameraTrackRef.current = nextCamera;
      const activeVideo = sharingScreen ? screenTrackRef.current : nextCamera;
      const nextStream = new MediaStream([...audioTracks, ...(activeVideo ? [activeVideo] : [])]);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      setCameraEnabled(true);
      cameraEnabledRef.current = true;
      setCallMode('video');
      announceMediaState(true, sharingScreen);
    } catch (failure) {
      if (newlyRequestedTrack && cameraTrackRef.current !== newlyRequestedTrack) newlyRequestedTrack.stop();
      setError(failure.name === 'NotAllowedError' ? 'Camera access was blocked. Allow camera access and try again.' : failure.message || 'Could not change the camera state.');
    } finally {
      setCameraPending(false);
    }
  };

  const toggleCallMode = async () => {
    if (sharingScreen) return;
    if (callMode === 'video') {
      if (cameraEnabled) await toggleCamera();
      setCallMode('audio');
      return;
    }
    setCallMode('video');
    if (!cameraEnabled) await toggleCamera();
  };

  const sendChat = async (event) => {
    event.preventDefault();
    const text = chatText.trim();
    if (!text || sendingChat) return;
    setSendingChat(true);
    setError('');
    const channels = [...connectionsRef.current.values()]
      .map((record) => record.dataChannel)
      .filter((dataChannel) => dataChannel?.readyState === 'open');
    if (!channels.length) {
      setError('No one else is connected yet, so this message cannot be delivered.');
      setSendingChat(false);
      return;
    }
    const message = {
      id: globalThis.crypto?.randomUUID?.() || `message-${Date.now()}`,
      senderId: currentUser.id,
      senderName: currentUser.name || currentUser.email,
      text: text.slice(0, 4000),
      createdAt: new Date().toISOString(),
    };
    setMessages((current) => [...current, message]);
    setChatText('');
    try {
      const delivered = await Promise.all(channels.map((dataChannel) => sendData(dataChannel, { type: 'chat', message })));
      if (delivered.some((result) => !result)) throw new Error('A chat message could not reach every participant.');
    } catch {
      setError('A chat message could not reach every participant.');
    } finally {
      setSendingChat(false);
    }
  };

  const shareFile = async (file) => {
    if (!file || sendingChat) return;
    if (file.size > MAX_SHARED_FILE_BYTES) {
      setError('Choose a file smaller than 8 MB for live sharing.');
      return;
    }
    const channels = [...connectionsRef.current.values()]
      .map((record) => record.dataChannel)
      .filter((dataChannel) => dataChannel?.readyState === 'open');
    if (!channels.length) {
      setError('Someone needs to join the room before you can share a file.');
      return;
    }

    setSendingChat(true);
    setError('');
    const id = globalThis.crypto?.randomUUID?.() || `file-${Date.now()}`;
    const createdAt = new Date().toISOString();
    const url = URL.createObjectURL(file);
    attachmentUrlsRef.current.add(url);
    setMessages((current) => [...current, {
      id,
      senderId: currentUser.id,
      senderName: currentUser.name || currentUser.email,
      createdAt,
      attachment: { name: file.name, type: file.type, size: file.size, url },
    }]);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const totalChunks = Math.max(1, Math.ceil(bytes.length / FILE_CHUNK_BYTES));
      const metadata = {
        type: 'file-start', id, senderId: currentUser.id,
        senderName: currentUser.name || currentUser.email,
        name: file.name, mime: file.type || 'application/octet-stream',
        size: file.size, totalChunks, createdAt,
      };
      await Promise.all(channels.map(async (dataChannel) => {
        if (!await sendData(dataChannel, metadata)) throw new Error('A participant could not receive this file.');
        for (let index = 0; index < totalChunks; index += 1) {
          const chunk = bytes.subarray(index * FILE_CHUNK_BYTES, (index + 1) * FILE_CHUNK_BYTES);
          if (!await sendData(dataChannel, { type: 'file-chunk', id, index, data: bytesToBase64(chunk) })) throw new Error('A file transfer was interrupted.');
        }
      }));
    } catch {
      setError('The file transfer was interrupted. Try sharing it again.');
    } finally {
      setSendingChat(false);
    }
  };

  const copyInvite = async () => {
    try {
      if (await onCopyLink?.() === false) return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError('Could not copy the meeting link.');
    }
  };

  const muteEveryone = async () => {
    if (!canManageRef.current) return;
    try {
      if (!channelRef.current) throw new Error('Join the meeting before muting participants.');
      await channelRef.current.send({
        type: 'broadcast',
        event: 'mute-all',
        payload: { from: String(currentUser.id) },
      });
      onNotice?.('Everyone else has been muted. Participants can unmute themselves.');
    } catch (failure) {
      setError(failure.message || 'Could not mute the participants.');
    }
  };

  const sendReaction = async (reactionId) => {
    if (!VALID_REACTION_IDS.has(reactionId)) return;
    const id = globalThis.crypto?.randomUUID?.() || `reaction-${Date.now()}-${Math.random()}`;
    showReactionRef.current?.(String(currentUser.id), reactionId, id);
    try {
      if (!channelRef.current) throw new Error('Join the meeting before sending a reaction.');
      await channelRef.current.send({
        type: 'broadcast',
        event: 'reaction',
        payload: { id, from: String(currentUser.id), reactionId },
      });
    } catch (failure) {
      setError(failure.message || 'Could not send that reaction.');
    }
  };

  const raiseHand = async () => {
    if (!channelRef.current) {
      setError('Join the meeting before raising your hand.');
      return;
    }
    const nextRaisedState = !handRaisedRef.current;
    handRaisedRef.current = nextRaisedState;
    setHandRaised(nextRaisedState);
    if (!nextRaisedState) return;

    const payload = {
      id: globalThis.crypto?.randomUUID?.() || `raise-hand-${Date.now()}-${Math.random()}`,
      from: String(currentUser.id),
      name: currentUser.name || currentUser.email || 'A participant',
    };
    showRaiseHandRef.current?.(payload);
    try {
      await channelRef.current.send({ type: 'broadcast', event: 'raise-hand', payload });
    } catch (failure) {
      setError(failure.message || 'Could not raise your hand.');
    }
  };

  useEffect(() => {
    const nativeBridge = typeof window !== 'undefined' ? window.VikaTechNative : null;
    const nativeCaptureAvailable = Boolean(nativeBridge?.startScreenCapture && nativeBridge?.stopScreenCapture && HTMLCanvasElement.prototype.captureStream);
    const browserCaptureAvailable = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
    setScreenShareAvailable(nativeCaptureAvailable || browserCaptureAvailable);
  }, []);

  useEffect(() => {
    const channel = channelRef.current;
    if (!channel) return;
    const payload = {
      from: String(currentUser.id),
      micEnabled: micEnabledRef.current,
      cameraEnabled: cameraEnabledRef.current,
      sharingScreen: sharingScreenRef.current,
      handRaised,
      avatarId,
    };
    void channel.send({ type: 'broadcast', event: 'media-state', payload });
    void channel.track({
      userId: String(currentUser.id),
      name: currentUser.name || currentUser.email,
      email: currentUser.email,
      avatarId,
      micEnabled: micEnabledRef.current,
      cameraEnabled: cameraEnabledRef.current,
      sharingScreen: sharingScreenRef.current,
      handRaised,
      joinedAt: new Date().toISOString(),
    });
  }, [avatarId, currentUser?.email, currentUser?.id, currentUser?.name, handRaised]);

  const cleanupAndroidScreenCapture = (stopNative = false) => {
    const capture = nativeScreenCaptureRef.current;
    if (!capture) return;
    nativeScreenCaptureRef.current = null;
    window.clearTimeout(capture.timeoutId);
    window.removeEventListener('vika-native-screen-frame', capture.onFrame);
    window.removeEventListener('vika-native-screen-error', capture.onError);
    window.removeEventListener('vika-native-screen-ended', capture.onEnded);
    if (stopNative) window.VikaTechNative?.stopScreenCapture?.();
  };

  const startAndroidScreenCapture = () => new Promise((resolve, reject) => {
    const nativeBridge = window.VikaTechNative;
    if (!nativeBridge?.startScreenCapture || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
      reject(new Error('Android screen sharing is unavailable in this app build.'));
      return;
    }

    const canvas = document.createElement('canvas');
    const portrait = window.innerHeight > window.innerWidth;
    canvas.width = portrait ? 360 : 640;
    canvas.height = portrait ? 640 : 360;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      reject(new Error('Could not prepare the Android screen share.'));
      return;
    }
    context.fillStyle = '#000';
    context.fillRect(0, 0, canvas.width, canvas.height);
    const stream = canvas.captureStream(6);
    let firstFrameReceived = false;
    let imageLoading = false;
    const cleanup = (stopNative = false) => cleanupAndroidScreenCapture(stopNative);
    const fail = (failure) => {
      cleanup(true);
      stream.getTracks().forEach((track) => track.stop());
      reject(failure instanceof Error ? failure : new Error('Android screen sharing could not start.'));
    };
    const capture = {
      canvas,
      stream,
      timeoutId: null,
      onFrame: null,
      onError: null,
      onEnded: null,
    };
    capture.onFrame = (event) => {
      if (!event.detail || imageLoading) return;
      imageLoading = true;
      const frame = new Image();
      frame.onload = () => {
        context.drawImage(frame, 0, 0, canvas.width, canvas.height);
        imageLoading = false;
        if (!firstFrameReceived) {
          firstFrameReceived = true;
          window.clearTimeout(capture.timeoutId);
          capture.timeoutId = null;
          resolve(stream);
        }
      };
      frame.onerror = () => { imageLoading = false; };
      frame.src = String(event.detail);
    };
    capture.onError = (event) => {
      const message = String(event.detail || 'Android screen sharing was denied.');
      if (firstFrameReceived) {
        setError(message);
        stopScreenShare(true);
      } else {
        fail(new Error(message));
      }
    };
    capture.onEnded = () => {
      cleanup(false);
      if (!firstFrameReceived) {
        stream.getTracks().forEach((track) => track.stop());
        reject(new Error('Android screen sharing ended before the first frame arrived.'));
      } else if (sharingScreenRef.current) {
        stopScreenShare(true);
      } else {
        stream.getTracks().forEach((track) => track.stop());
      }
    };
    nativeScreenCaptureRef.current = capture;
    window.addEventListener('vika-native-screen-frame', capture.onFrame);
    window.addEventListener('vika-native-screen-error', capture.onError);
    window.addEventListener('vika-native-screen-ended', capture.onEnded);
    capture.timeoutId = window.setTimeout(() => fail(new Error('Android did not provide a screen capture. Try sharing again.')), 15000);
    try {
      nativeBridge.startScreenCapture();
    } catch (failure) {
      fail(failure);
    }
  });

  const stopScreenShare = (stopTrack = true) => {
    const screenTrack = screenTrackRef.current;
    if (!screenTrack && !sharingScreenRef.current) return;
    screenTrackRef.current = null;
    if (screenTrack) {
      screenTrack.onended = null;
      if (stopTrack && screenTrack.readyState !== 'ended') screenTrack.stop();
    }
    const cameraTrack = cameraTrackRef.current?.readyState === 'live' ? cameraTrackRef.current : null;
    for (const record of connectionsRef.current.values()) {
      void record.videoSender?.replaceTrack(cameraTrack).catch(() => {});
      if (record.videoSender) void setVideoSenderShareLimits(record.videoSender, false);
    }
    const activeStream = localStreamRef.current || localStream;
    const nextLocalStream = new MediaStream([...(activeStream?.getAudioTracks() || []), ...(cameraTrack ? [cameraTrack] : [])]);
    localStreamRef.current = nextLocalStream;
    setLocalStream(nextLocalStream);
    setCameraEnabled(Boolean(cameraTrack));
    cameraEnabledRef.current = Boolean(cameraTrack);
    setSharingScreen(false);
    sharingScreenRef.current = false;
    cleanupAndroidScreenCapture(true);
    announceMediaState(Boolean(cameraTrack), false);
  };

  const toggleScreenShare = async () => {
    if (!localStream) return;
    if (sharingScreenRef.current) {
      stopScreenShare();
      return;
    }
    const useNativeAndroidCapture = Boolean(window.VikaTechNative?.startScreenCapture);
    if (!screenShareAvailable || (!useNativeAndroidCapture && typeof navigator.mediaDevices?.getDisplayMedia !== 'function')) {
      setError('Screen sharing is not available in this app. Use the VikaTech desktop app or a desktop browser to present.');
      return;
    }
    setSharingPending(true);
    let screenStream = null;
    try {
      screenStream = useNativeAndroidCapture
        ? await startAndroidScreenCapture()
        : await navigator.mediaDevices.getDisplayMedia({
          video: SCREEN_VIDEO_CONSTRAINTS,
          audio: false,
        });
      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) throw new Error('The screen capture did not provide a video track.');
      screenTrack.contentHint = 'detail';
      await screenTrack.applyConstraints(SCREEN_VIDEO_CONSTRAINTS).catch(() => {});
      screenTrackRef.current = screenTrack;
      await Promise.all([...connectionsRef.current.values()].map(async (record) => {
        if (!record.videoSender) return;
        await record.videoSender.replaceTrack(screenTrack);
        await setVideoSenderShareLimits(record.videoSender, true);
      }));
      cameraTrackRef.current?.stop();
      cameraTrackRef.current = null;
      setCameraEnabled(false);
      cameraEnabledRef.current = false;
      const nextStream = new MediaStream([...(localStreamRef.current || localStream).getAudioTracks(), screenTrack]);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      setSharingScreen(true);
      sharingScreenRef.current = true;
      announceMediaState(false, true);
      onNotice?.(useNativeAndroidCapture
        ? 'Android screen sharing is sent at up to 640 × 640 pixels and 6 fps to reduce battery and data use.'
        : 'Screen sharing can use up to 1080p at 15 fps. WebRTC adjusts quality to available network bandwidth; your camera is paused while presenting.');
      screenTrack.onended = () => stopScreenShare(false);
    } catch (failure) {
      screenStream?.getTracks().forEach((track) => track.stop());
      cleanupAndroidScreenCapture(true);
      for (const record of connectionsRef.current.values()) {
        void record.videoSender?.replaceTrack(cameraTrackRef.current || null).catch(() => {});
        if (record.videoSender) void setVideoSenderShareLimits(record.videoSender, false);
      }
      screenTrackRef.current = null;
      setSharingScreen(false);
      if (failure.name === 'AbortError') {
        setError('Desktop screen sharing was cancelled or the source picker could not open. Click Present screen and choose a screen or window.');
      } else if (failure.name === 'NotAllowedError') {
        setError('Screen sharing permission was denied. Click Present screen again and allow the desktop capture request.');
      } else {
        setError(failure.message || 'Screen sharing could not start.');
      }
    } finally {
      setSharingPending(false);
    }
  };

  const leaveCall = async () => {
    if (leaving) return;
    setLeaving(true);
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraTrackRef.current?.stop();
    screenTrackRef.current?.stop();
    cleanupAndroidScreenCapture(true);
    try { await channelRef.current?.untrack(); } catch {}
    await onLeave?.();
  };

  const navigateAway = async (destination) => {
    await leaveCall();
    window.location.assign(destination);
  };

  const endMeetingForEveryone = async () => {
    if (!isHost || leaving) return;
    if (!window.confirm('End this meeting for everyone?')) return;
    setLeaving(true);
    setError('');
    try {
      const endedMeeting = await onEnd?.();
      try {
        await channelRef.current?.send({
          type: 'broadcast',
          event: 'room-ended',
          payload: { hostId: String(currentUser.id) },
        });
      } catch {}
      try { await channelRef.current?.untrack(); } catch {}
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraTrackRef.current?.stop();
      screenTrackRef.current?.stop();
      cleanupAndroidScreenCapture(true);
      await onEndComplete?.(endedMeeting);
    } catch (failure) {
      setLeaving(false);
      setError(failure.message || 'Could not end the meeting for everyone.');
    }
  };


  const remoteTiles = useMemo(() => Object.entries(remoteFeeds), [remoteFeeds]);
  const meetingInvitees = (invitees || []).filter((person) => String(person.id) !== String(currentUser.id));
  const totalPeople = 1 + remotePeople.length;
  const raisedHandParticipants = [
    ...(handRaised ? [{ id: String(currentUser.id), name: currentUser.name || currentUser.email || 'You', isYou: true }] : []),
    ...remotePeople.filter((person) => person.handRaised),
  ];
  const remotePresenter = remotePeople.find((person) => person.sharingScreen);
  const presenter = sharingScreen
    ? { id: String(currentUser.id), name: currentUser.name || currentUser.email || 'You', avatarId, stream: localStream, local: true }
    : remotePresenter
      ? { ...remotePresenter, stream: remoteFeeds[remotePresenter.id]?.stream || null, local: false }
      : null;
  const presentationLayout = Boolean(fullScreen && presenter);
  const panelOpen = Boolean(sidePanel) && !(presentationLayout && sidePanel === 'people');
  const isOwnMessage = (message) => message.senderId === currentUser.id;
  const videoTileCount = 1 + remoteTiles.length;
  const videoTileColumns = fullScreen ? (videoTileCount <= 1 ? 1 : videoTileCount <= 4 ? 2 : 3) : (remoteTiles.length < 2 ? 1 : remoteTiles.length < 5 ? 2 : 3);
  const videoTileRows = Math.ceil(videoTileCount / videoTileColumns);

  if (!localStream) {
    return (
      <section className={fullScreen ? 'flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#12171e] dark:text-white' : 'overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 text-slate-900 shadow-2xl dark:border-[#252c35] dark:bg-[#12171e] dark:text-white'} aria-label="Join VikaTech meeting">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 dark:border-white/10 sm:px-6">
          <div className="min-w-0"><p className="text-[10px] font-black uppercase tracking-[.2em] text-slate-500 dark:text-[#aab4c2]">VikaTech video room</p><h2 className="mt-1 truncate text-base font-black sm:text-lg">{meeting.title}</h2></div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2"><MeetingBackSelect onNavigate={navigateAway} /><button type="button" onClick={() => void copyInvite()} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-bold text-slate-700 hover:bg-white dark:border-white/15 dark:text-white/80 dark:hover:bg-white/5"><Copy size={14} /> {copied ? 'Copied' : 'Copy invite'}</button></div>
        </div>
        <div className={fullScreen ? 'grid min-h-0 flex-1 gap-3 overflow-hidden p-3 sm:gap-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_320px]' : 'grid gap-6 p-4 sm:p-7 lg:grid-cols-[minmax(0,1fr)_290px]'}>
          <div className={fullScreen ? 'flex min-h-0 flex-col items-center justify-center overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-center dark:border-white/10 dark:bg-[#202630] sm:p-8' : 'flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-white/10 dark:bg-[#202630]'}>
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-800 dark:bg-[#283c34] dark:text-emerald-300"><Video size={27} /></div>
            <h3 className="mt-4 text-lg font-black">Ready to join?</h3>
            <p className="mt-1 max-w-sm text-xs leading-5 text-slate-600 dark:text-white/55">Your microphone and camera will be requested when you join. You can turn them off at any time.</p>
            {error && <p role="alert" className="mt-4 max-w-md rounded-xl border border-red-300 bg-red-50 p-3 text-xs leading-5 text-red-800 dark:border-red-400/25 dark:bg-red-400/10 dark:text-red-200">{error}</p>}
            <div className="mt-4 w-full max-w-md"><p className="mb-2 text-[10px] font-black uppercase tracking-[.15em] text-slate-500 dark:text-white/45">Choose your meeting avatar</p><div className="flex flex-wrap justify-center gap-2">{MEETING_AVATARS.map((avatar) => <button key={avatar.id} type="button" onClick={() => setAvatarId(avatar.id)} aria-label={`Choose ${avatar.label} avatar`} aria-pressed={avatarId === avatar.id} className={`flex h-11 w-11 items-center justify-center rounded-2xl border transition duration-200 hover:-translate-y-0.5 hover:scale-110 active:scale-95 ${avatarId === avatar.id ? 'border-emerald-500 bg-emerald-100 shadow-[0_0_0_3px_rgba(16,185,129,.2)] dark:bg-emerald-500/15' : 'border-slate-200 bg-slate-50 hover:bg-white dark:border-white/10 dark:bg-white/[.04] dark:hover:bg-white/10'}`}><AvatarImage id={avatar.id} size={30} className="h-[30px] w-[30px]" /></button>)}</div></div>
            <div className="mt-5 flex flex-wrap justify-center gap-2"><button type="button" onClick={() => void startMedia(true)} disabled={joining || leaving} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-700 px-5 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-60 dark:bg-[#31866b] dark:hover:bg-[#3a9d7e]">{joining ? <LoaderCircle size={15} className="animate-spin" /> : <Video size={15} />} Join with mic &amp; camera</button><button type="button" onClick={() => void startMedia(false)} disabled={joining || leaving} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-300 px-4 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-white/15 dark:text-white/80 dark:hover:bg-white/5">{joining ? <LoaderCircle size={14} className="animate-spin" /> : null} Join audio only</button></div>
            <button type="button" onClick={() => void leaveCall()} disabled={leaving || joining} className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-white/55 dark:hover:bg-white/5 dark:hover:text-white">{leaving ? <LoaderCircle size={13} className="animate-spin" /> : <PhoneOff size={13} />} Leave without joining</button>
          </div>
          <aside className={fullScreen ? 'min-h-0 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#191f27]' : 'rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#191f27]'}>
            <div className="flex items-center justify-between"><h3 className="text-sm font-black">People</h3><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-700 dark:bg-white/10 dark:text-white">{1 + remotePeople.length}</span></div>
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-slate-100 p-3 dark:bg-white/[.04]"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-100 text-[11px] font-black text-violet-900 dark:bg-[#6c596f] dark:text-white">{initials(currentUser.name, currentUser.email)}</span><div className="min-w-0"><p className="truncate text-xs font-bold">{currentUser.name || currentUser.email} (you)</p><p className="text-[10px] text-slate-500 dark:text-white/45">{isHost ? 'Meeting host' : 'Joining'}</p></div></div>
            {remotePeople.map((person) => <div key={person.id} className="mt-2 flex items-center gap-3 rounded-xl bg-slate-100 p-3 dark:bg-white/[.04]"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-100 text-[11px] font-black text-sky-900 dark:bg-[#3b6176] dark:text-white">{initials(person.name, person.email)}</span><div className="min-w-0"><p className="truncate text-xs font-bold">{person.name}</p><p className="text-[10px] text-slate-500 dark:text-white/45">In the call</p></div></div>)}
          </aside>
        </div>
        <p className="border-t border-slate-200 px-5 py-3 text-[10px] leading-4 text-slate-500 dark:border-white/10 dark:text-white/45">Video and chat are live between participants. {turnConfigured ? 'TURN relay is configured for cross-network calls.' : 'For cross-network calls, configure Cloudflare TURN keys or a self-hosted TURN_URL and TURN_SECRET.'}</p>
      </section>
    );
  }

  return (
    <section ref={roomSectionRef} className={fullScreen ? 'flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#12171e] dark:text-white' : 'overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 text-slate-900 shadow-2xl dark:border-[#252c35] dark:bg-[#12171e] dark:text-white'} aria-label="VikaTech meeting call">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 dark:border-white/10 sm:px-5">
        <div className="min-w-0"><p className="text-[9px] font-black uppercase tracking-[.2em] text-slate-500 dark:text-[#91a0b2]">VikaTech {callMode === 'audio' ? 'audio' : 'video'} call · {totalPeople} {totalPeople === 1 ? 'person' : 'people'}</p><h2 className="mt-0.5 truncate text-sm font-black">{meeting.title}</h2></div>
        <div className="flex min-w-0 shrink-0 flex-wrap items-center justify-end gap-2">
          <MeetingBackSelect onNavigate={navigateAway} />
          {canManage && <button type="button" onClick={() => setSidePanel('people')} className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-[10px] font-black text-slate-700 transition hover:bg-white dark:border-white/15 dark:text-white/75 dark:hover:bg-white/5"><Users size={13} /> Call team</button>}
          <button type="button" onClick={() => void toggleCallMode()} disabled={cameraPending || sharingPending || sharingScreen} aria-label={callMode === 'video' ? 'Switch to audio call' : 'Switch to video call'} className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-[10px] font-black text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#31866b] dark:hover:bg-[#3a9d7e]">{callMode === 'video' ? <Phone size={13} /> : <Video size={13} />}{callMode === 'video' ? 'Switch to audio call' : 'Switch to video call'}</button>
          <button type="button" onClick={() => void copyInvite()} className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-[10px] font-black text-slate-700 transition hover:bg-white dark:border-white/15 dark:text-white/75 dark:hover:bg-white/5"><Copy size={13} /> {copied ? 'Copied' : 'Copy invite'}</button>
        </div>
      </header>

      <div className={fullScreen ? `relative grid min-h-0 min-w-0 flex-1 gap-2 overflow-hidden p-2 transition-[grid-template-columns] duration-300 ease-in-out sm:gap-3 sm:p-4 ${panelOpen ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}` : `grid min-h-[430px] gap-3 p-3 transition-[grid-template-columns] duration-300 ease-in-out sm:p-4 ${panelOpen ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
        <div onDoubleClick={() => void toggleRoomFullscreen()} onTouchEnd={handleVideoTouchEnd} className={presentationLayout ? 'relative grid h-full min-h-0 min-w-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] gap-2 overflow-hidden touch-manipulation lg:grid-cols-[190px_minmax(0,1fr)] lg:grid-rows-1' : fullScreen ? 'relative grid h-full min-h-0 min-w-0 content-center gap-2 overflow-hidden touch-manipulation transition-[grid-template-columns,grid-template-rows] duration-300 ease-in-out sm:gap-3' : 'relative grid content-center gap-3 touch-manipulation transition-[grid-template-columns,grid-template-rows] duration-300 ease-in-out'} style={presentationLayout ? undefined : { gridTemplateColumns: `repeat(${videoTileColumns}, minmax(0, 1fr))`, ...(fullScreen ? { gridTemplateRows: `repeat(${videoTileRows}, minmax(0, 1fr))` } : {}) }}>
          {presentationLayout ? <>
            <aside className="flex min-h-0 flex-row gap-2 overflow-x-auto overflow-y-hidden pb-1 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:pr-1">
              <VideoFeed compact stream={sharingScreen ? null : localStream} muted label={`${currentUser.name || currentUser.email} (you)`} avatarId={avatarId} handRaised={handRaised} reactionEvents={reactionEventsByUser[String(currentUser.id)] || []} cameraOff={!cameraEnabled || sharingScreen} />
              {remotePeople.map((person) => <VideoFeed compact key={person.id} stream={person.sharingScreen ? null : remoteFeeds[person.id]?.stream || null} volume={outputVolume} label={person.name} avatarId={person.avatarId} handRaised={person.handRaised} reactionEvents={reactionEventsByUser[person.id] || []} cameraOff={callMode === 'audio' || person.sharingScreen || remoteCameraStates[person.id] === false} />)}
            </aside>
            <div className="relative min-h-0 min-w-0 overflow-hidden rounded-xl bg-black sm:rounded-2xl">
              <VideoFeed fullScreen stream={presenter.stream} muted={presenter.local} volume={outputVolume} audioEnabled={!presenter.local} label={`Screen shared by ${presenter.local ? 'you' : presenter.name}`} avatarId={presenter.avatarId} handRaised={presenter.local ? handRaised : presenter.handRaised} reactionEvents={reactionEventsByUser[presenter.id] || []} cameraOff={!presenter.stream} screenShare />
              {!presenter.stream && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-xs font-bold text-white/70">Loading shared screen…</div>}
            </div>
          </> : <>
            <VideoFeed fullScreen={fullScreen} stream={localStream} muted audioEnabled={micEnabled} label={(currentUser.name || currentUser.email) + (isHost ? ' · Host' : ' · You')} avatarId={avatarId} handRaised={handRaised} reactionEvents={reactionEventsByUser[String(currentUser.id)] || []} cameraOff={callMode === 'audio' || (!cameraEnabled && !sharingScreen)} screenShare={sharingScreen} />
            {remoteTiles.map(([id, participant]) => {
              const person = remotePeople.find((item) => item.id === id);
              return <VideoFeed fullScreen={fullScreen} key={id} stream={participant.stream} volume={outputVolume} label={participant.name} avatarId={person?.avatarId} handRaised={person?.handRaised} reactionEvents={reactionEventsByUser[id] || []} cameraOff={callMode === 'audio' || remoteCameraStates[id] === false} screenShare={person?.sharingScreen} />;
            })}
            {remoteTiles.length === 0 && fullScreen && <div className="pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1.5 text-[10px] font-bold text-white backdrop-blur">Waiting for your team to join</div>}
            {!fullScreen && remoteTiles.length === 0 && <div className="flex aspect-video min-h-[180px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-5 text-center dark:border-white/15 dark:bg-[#1b2129]"><Users size={22} className="text-slate-400 dark:text-white/35" /><p className="mt-2 text-xs font-bold text-slate-700 dark:text-white/75">Waiting for your team</p><p className="mt-1 text-[10px] text-slate-500 dark:text-white/40">Invite an admin to join the room.</p></div>}
          </>}
          {raiseHandCards.length > 0 && <div aria-live="polite" className="pointer-events-none absolute bottom-2 left-1/2 z-30 flex w-[min(92%,360px)] -translate-x-1/2 flex-col gap-1.5 sm:bottom-4">
            {raiseHandCards.map((card) => <div key={card.id} className="meeting-raise-hand-toast flex items-center gap-3 rounded-2xl border border-amber-200/80 bg-white/95 px-3 py-2.5 text-slate-900 shadow-xl backdrop-blur-md dark:border-amber-300/20 dark:bg-[#202630]/95 dark:text-white">
              <span aria-hidden="true" className="text-amber-800 dark:text-amber-200"><Hand size={23} /></span>
              <div className="min-w-0 flex-1"><p className="truncate text-[11px] font-black">{card.name}</p><p className="text-[10px] text-slate-600 dark:text-white/60">raised a hand</p></div>
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-500" />
            </div>)}
          </div>}
        </div>

        {panelOpen && <aside className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white animate-slide-up transition-[opacity,transform] duration-300 ease-out dark:border-white/10 dark:bg-[#191f27] ${fullScreen ? 'absolute inset-x-2 bottom-2 top-1/4 z-20 shadow-2xl lg:relative lg:inset-auto lg:col-start-2 lg:row-start-1 lg:w-[320px]' : 'min-h-[300px]'}`}>
          {fullScreen && <div className="flex h-5 shrink-0 items-center justify-center lg:hidden" onTouchStart={(event) => { panelDragStartRef.current = event.touches[0]?.clientY || 0; }} onTouchEnd={(event) => { const endY = event.changedTouches[0]?.clientY || 0; if (endY - panelDragStartRef.current > 60) setSidePanel(''); panelDragStartRef.current = 0; }}><span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-white/25" /></div>}
          <div className="flex items-center justify-between border-b border-slate-200 p-2.5 dark:border-white/10"><div className="flex gap-1"><button type="button" onClick={() => setSidePanel('people')} aria-pressed={sidePanel === 'people'} className={"inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-black " + (sidePanel === 'people' ? 'bg-slate-200 text-slate-900 dark:bg-white/10 dark:text-white' : 'text-slate-500 hover:bg-slate-100 dark:text-white/55 dark:hover:bg-white/5')}><Users size={13} /> People</button><button type="button" onClick={() => setSidePanel('chat')} aria-pressed={sidePanel === 'chat'} className={"inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-black " + (sidePanel === 'chat' ? 'bg-slate-200 text-slate-900 dark:bg-white/10 dark:text-white' : 'text-slate-500 hover:bg-slate-100 dark:text-white/55 dark:hover:bg-white/5')}><MessageCircle size={13} /> Chat</button></div><button type="button" onClick={() => setSidePanel('')} aria-label="Close meeting side panel" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-white/55 dark:hover:bg-white/10"><X size={14} /></button></div>

          {sidePanel === 'people' ? <div className="flex-1 overflow-y-auto p-3.5 animate-fade-in">
            <div className="flex items-center justify-between"><h3 className="text-xs font-black">In this call</h3><span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-black text-slate-600 dark:bg-white/10 dark:text-white/75">{1 + remotePeople.length}</span></div>
            {raisedHandParticipants.length > 0 && <section aria-live="polite" className="mt-3 rounded-xl border border-amber-300/70 bg-amber-50 p-3 dark:border-amber-300/15 dark:bg-amber-300/[.07]">
              <div className="flex items-center justify-between"><h4 className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-amber-900 dark:text-amber-100"><Hand size={13} /> Hands raised</h4><span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[9px] font-black text-amber-950 dark:bg-amber-200/15 dark:text-amber-100">{raisedHandParticipants.length}</span></div>
              <div className="mt-2 space-y-1.5">{raisedHandParticipants.map((person) => <div key={person.id} className="flex items-center gap-2 text-[11px] font-bold text-slate-800 dark:text-white/90"><Hand size={13} className="shrink-0 text-amber-700 dark:text-amber-200" /><span className="truncate">{person.name}{person.isYou ? ' (you)' : ''}</span></div>)}</div>
            </section>}
            <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-slate-100 p-2.5 dark:bg-white/[.04]"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-[10px] font-black text-violet-900 dark:bg-[#6c596f] dark:text-white">{initials(currentUser.name, currentUser.email)}</span><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-bold">{currentUser.name || currentUser.email} (you)</p><p className="text-[9px] text-slate-500 dark:text-white/40">{isHost ? 'Meeting host' : 'In the call'}</p></div><span title={micEnabled ? 'Microphone on' : 'Microphone muted'} aria-label={micEnabled ? 'Microphone on' : 'Microphone muted'} className={micEnabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-300'}>{micEnabled ? <Mic size={15} /> : <MicOff size={15} />}</span></div>
            {remotePeople.map((person) => <div key={person.id} className="mt-2 flex items-center gap-2.5 rounded-xl bg-slate-100 p-2.5 dark:bg-white/[.04]"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-100 text-[10px] font-black text-sky-900 dark:bg-[#3b6176] dark:text-white">{initials(person.name, person.email)}</span><div className="min-w-0 flex-1"><p className="truncate text-[11px] font-bold">{person.name}</p><p className="text-[9px] text-emerald-700 dark:text-emerald-300">Connected</p></div><span title={person.micEnabled ? 'Microphone on' : 'Microphone muted'} aria-label={person.micEnabled ? 'Microphone on' : 'Microphone muted'} className={person.micEnabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-300'}>{person.micEnabled ? <Mic size={15} /> : <MicOff size={15} />}</span></div>)}
            {canManage && <><p className="mb-1 mt-4 text-[9px] font-black uppercase tracking-[.16em] text-slate-500 dark:text-white/45">Invite team</p>{inviteesLoading ? <p className="border-t border-slate-200 py-2 text-[10px] text-slate-500 dark:border-white/[.06] dark:text-white/45">Loading team…</p> : meetingInvitees.length ? meetingInvitees.map((person) => {
              const status = inviteStatuses?.[person.email];
              const isBusy = status?.busy || ['calling', 'accepted'].includes(status?.status);
              const statusLabel = status?.status === 'calling' ? 'Calling…' : status?.status === 'accepted' ? 'Accepted · joining…' : status?.status === 'connected' ? 'Connected' : status?.status === 'sent' ? 'Call link emailed' : status?.label || person.email;
              return <div key={person.email} className="flex items-center gap-2 border-t border-slate-200 py-2 dark:border-white/[.06]"><div className="min-w-0 flex-1"><p className="truncate text-[10px] font-bold">{person.name}</p><p className="truncate text-[9px] text-slate-500 dark:text-white/40">{statusLabel}</p></div><button type="button" onClick={() => onInvite?.(person)} disabled={isBusy} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-300 px-2 py-1.5 text-[9px] font-black text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:text-white/75 dark:hover:bg-white/5">{isBusy ? <LoaderCircle size={12} className="animate-spin" /> : status?.status === 'connected' ? <Check size={13} className="text-emerald-700 dark:text-emerald-300" /> : status?.status === 'sent' ? 'Sent' : 'Call'}</button></div>;
            }) : <p className="border-t border-slate-200 py-2 text-[10px] text-slate-500 dark:border-white/[.06] dark:text-white/45">No other team members are available to call.</p>}</>}
          </div> : <div className="flex min-h-0 flex-1 flex-col animate-fade-in">
            <div className="flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
              {messages.length ? messages.map((message) => <article key={message.id} className={"max-w-[94%] rounded-xl border p-2.5 " + (isOwnMessage(message) ? 'ml-auto border-emerald-200 bg-emerald-50 dark:border-emerald-400/20 dark:bg-emerald-500/[.08]' : 'border-slate-200 bg-slate-50 dark:border-white/[.08] dark:bg-white/[.03]')}>
                <div className="flex items-center justify-between gap-3"><p className="truncate text-[9px] font-black text-slate-700 dark:text-white/75">{isOwnMessage(message) ? 'You' : message.senderName}</p><time className="shrink-0 text-[8px] text-slate-500 dark:text-white/40">{formatMessageTime(message.createdAt)}</time></div>
                {message.text && <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-4 text-slate-800 dark:text-white/90">{message.text}</p>}
                {message.attachment && <div className="mt-2">{message.attachment.type?.startsWith('image/') ? <a href={message.attachment.url} download={message.attachment.name} className="block overflow-hidden rounded-lg"><img src={message.attachment.url} alt={message.attachment.name} className="max-h-44 w-full rounded-lg object-contain" /></a> : <a href={message.attachment.url} download={message.attachment.name} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 text-[10px] font-bold text-slate-700 dark:border-white/10 dark:bg-black/10 dark:text-white/80"><FileText size={16} className="shrink-0 text-accent" /><span className="min-w-0 flex-1 truncate">{message.attachment.name}<span className="block text-[8px] font-normal text-slate-500 dark:text-white/40">{formatFileSize(message.attachment.size)}</span></span><Download size={13} /></a>}</div>}
              </article>) : <div className="flex h-full min-h-32 flex-col items-center justify-center text-center"><MessageCircle size={21} className="text-slate-400 dark:text-white/35" /><p className="mt-2 text-[11px] font-bold text-slate-700 dark:text-white/75">No messages yet</p><p className="mt-1 max-w-[220px] text-[9px] leading-4 text-slate-500 dark:text-white/40">Chat and files are only shared live and disappear when you refresh.</p></div>}
              <div ref={messagesEndRef} />
            </div>
            <div className="border-t border-slate-200 p-2.5 dark:border-white/10"><p className="mb-2 text-[8px] leading-3 text-slate-500 dark:text-white/40">Temporary chat · Files up to 8 MB · Nothing is saved</p><form onSubmit={(event) => void sendChat(event)} className="flex items-end gap-1.5">
              <input ref={fileInputRef} type="file" className="hidden" onChange={(event) => { void shareFile(event.target.files?.[0]); event.target.value = ''; }} />
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={sendingChat} aria-label="Share a file or image" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:text-white/70 dark:hover:bg-white/5">{sendingChat ? <LoaderCircle size={14} className="animate-spin" /> : <Paperclip size={14} />}</button>
              <label className="sr-only" htmlFor="vika-meeting-chat-input">Message</label><textarea id="vika-meeting-chat-input" rows={1} maxLength={4000} value={chatText} onChange={(event) => setChatText(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Write a message…" className="max-h-20 min-h-9 min-w-0 flex-1 resize-y rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[10px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-accent dark:border-white/15 dark:bg-[#12171e] dark:text-white dark:placeholder:text-white/35" />
              <button type="submit" disabled={!chatText.trim() || sendingChat} aria-label="Send message" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-[var(--btn-text)] disabled:opacity-45">{sendingChat ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}</button>
            </form></div>
          </div>}
        </aside>}
      </div>

      {error && <p role="status" className={`mx-4 shrink-0 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-900 dark:border-amber-300/20 dark:bg-amber-300/[.07] dark:text-amber-100/80 ${fullScreen ? 'mb-1 max-h-14 overflow-y-auto' : 'mb-2'}`}>{error}</p>}
      <footer className={`relative flex shrink-0 flex-wrap items-center justify-center gap-1.5 border-t border-slate-200 bg-white px-2 dark:border-white/10 dark:bg-[#161c23] sm:gap-3 sm:px-3 ${fullScreen ? 'py-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] sm:py-3' : 'py-3 sm:py-4'}`}>
        <button type="button" onClick={toggleMic} aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'} className={"flex h-11 w-11 items-center justify-center rounded-full border " + (micEnabled ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]' : 'border-red-400/30 bg-red-600 text-white')}>{micEnabled ? <Mic size={17} /> : <MicOff size={17} />}</button>
        <button type="button" onClick={() => void toggleCamera()} aria-label={sharingScreen ? 'Camera paused while presenting' : cameraEnabled ? 'Turn camera off' : 'Turn camera on'} title={sharingScreen ? 'Camera is paused while presenting' : undefined} disabled={cameraPending || !localStream || sharingScreen} className={"flex h-10 w-10 items-center justify-center rounded-full border disabled:cursor-not-allowed disabled:opacity-40 sm:h-11 sm:w-11 " + (cameraEnabled ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]' : 'border-red-400/30 bg-red-600 text-white')}>{cameraPending ? <LoaderCircle size={16} className="animate-spin" /> : cameraEnabled ? <Video size={17} /> : <VideoOff size={17} />}</button>
        <button type="button" onClick={() => void toggleScreenShare()} aria-label={sharingScreen ? 'Stop presenting' : screenShareAvailable ? 'Present screen' : 'Screen sharing unavailable on this device'} title={sharingScreen ? 'Stop presenting' : screenShareAvailable ? 'Present screen' : 'Use the VikaTech desktop app or a desktop browser to present'} aria-pressed={sharingScreen} disabled={sharingPending || !localStream || (!screenShareAvailable && !sharingScreen)} className={"flex h-11 w-11 items-center justify-center rounded-full border disabled:cursor-not-allowed disabled:opacity-40 " + (sharingScreen ? 'border-emerald-300/30 bg-emerald-700 text-white dark:bg-emerald-600' : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]')}>{sharingPending ? <LoaderCircle size={16} className="animate-spin" /> : <MonitorUp size={17} />}</button>
        <div className="relative" ref={audioControlsRef}>
          <button type="button" onClick={() => setAudioControlsOpen((open) => !open)} aria-label="Open audio controls" aria-controls="vika-meeting-audio-controls" aria-expanded={audioControlsOpen} title="Audio controls" className={`flex h-10 w-10 items-center justify-center rounded-full border transition duration-200 hover:scale-105 active:scale-95 sm:h-11 sm:w-11 ${audioControlsOpen ? 'border-emerald-300/30 bg-emerald-700 text-white dark:bg-emerald-600' : outputVolume === 0 ? 'border-red-400/30 bg-red-600 text-white' : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]'}`}>
            {outputVolume === 0 ? <VolumeX size={17} /> : outputVolume < 0.5 ? <Volume1 size={17} /> : <Volume2 size={17} />}
          </button>
          {audioControlsOpen && <div id="vika-meeting-audio-controls" role="group" aria-label="Meeting audio controls" className="meeting-audio-popover absolute bottom-[calc(100%+0.75rem)] left-1/2 z-50 w-[min(18rem,calc(100vw-1.5rem))] rounded-2xl border border-slate-200 bg-white p-3 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#202630] dark:text-white">
            <div className="flex items-center justify-between gap-3">
              <div><p className="text-xs font-black">Audio controls</p><p className="mt-0.5 text-[10px] text-slate-500 dark:text-white/50">Adjust what you hear</p></div>
              <button type="button" onClick={() => setAudioControlsOpen(false)} aria-label="Close audio controls" className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-white"><X size={14} /></button>
            </div>
            <div className="mt-3 rounded-xl bg-slate-100 p-2.5 dark:bg-white/[.05]">
              <div className="mb-2 flex items-center justify-between gap-2"><label htmlFor="vika-meeting-output-volume" className="text-[10px] font-bold">Speaker volume</label><span className="min-w-9 text-right text-[10px] font-black tabular-nums text-emerald-700 dark:text-emerald-300">{Math.round(outputVolume * 100)}%</span></div>
              <div className="flex items-center gap-2"><VolumeX size={14} className="shrink-0 text-slate-500 dark:text-white/50" /><input id="vika-meeting-output-volume" type="range" min="0" max="1" step="0.01" value={outputVolume} onChange={(event) => setOutputVolume(Number(event.target.value))} aria-label="Speaker volume" className="h-2 min-w-0 flex-1 cursor-pointer accent-emerald-600" /><Volume2 size={15} className="shrink-0 text-slate-600 dark:text-white/70" /></div>
            </div>
            {canManage && <div className="mt-3 border-t border-slate-200 pt-3 dark:border-white/10">
              <p className="mb-2 text-[9px] font-black uppercase tracking-[.14em] text-slate-500 dark:text-white/45">Host controls</p>
              <button type="button" onClick={() => void muteEveryone()} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-left transition duration-200 hover:-translate-y-0.5 hover:bg-red-100 active:translate-y-0 dark:border-red-400/20 dark:bg-red-500/10 dark:hover:bg-red-500/15">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-600 text-white"><VolumeX size={15} /></span>
                <span><span className="block text-[10px] font-black text-red-800 dark:text-red-200">Mute all participants</span><span className="mt-0.5 block text-[9px] text-slate-600 dark:text-white/50">They can unmute themselves afterward</span></span>
              </button>
            </div>}
          </div>}
        </div>
        <button type="button" onClick={() => void raiseHand()} aria-label={handRaised ? 'Lower hand' : 'Raise hand'} title={handRaised ? 'Lower hand' : 'Raise hand'} aria-pressed={handRaised} className={"flex h-11 w-11 items-center justify-center rounded-full border transition-colors " + (handRaised ? 'border-amber-500 bg-amber-500 text-white shadow-md shadow-amber-900/20 dark:border-amber-400 dark:bg-amber-500 dark:text-slate-950' : 'border-amber-300 bg-amber-50 text-slate-900 hover:bg-amber-100 dark:border-amber-300/20 dark:bg-amber-300/[.08] dark:text-white dark:hover:bg-amber-300/15')}><Hand size={18} /></button>
        <div className="relative"><button type="button" onClick={() => setReactionPickerOpen((open) => !open)} aria-label="Choose a meeting reaction" aria-expanded={reactionPickerOpen} className={"flex h-10 w-10 items-center justify-center rounded-full border sm:h-11 sm:w-11 " + (reactionPickerOpen ? 'border-emerald-300/30 bg-emerald-700 text-white dark:bg-emerald-600' : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]')}><Smile size={17} /></button>
          {reactionPickerOpen && <div className="absolute bottom-12 left-1/2 z-40 flex -translate-x-1/2 gap-1.5 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl animate-fade-in dark:border-white/10 dark:bg-[#202630]" role="group" aria-label="Send a meeting reaction">{MEETING_REACTIONS.map((reaction) => <button key={reaction.id} type="button" onClick={() => void sendReaction(reaction.id)} aria-label={reaction.label} title={reaction.label} className="flex h-10 w-10 items-center justify-center rounded-xl transition hover:-translate-y-1 hover:scale-110 hover:bg-slate-100 active:scale-95 dark:hover:bg-white/10"><Image src={`/meeting/reactions/${reaction.id}.svg`} width={28} height={28} unoptimized alt="" aria-hidden="true" /></button>)}</div>}
        </div>
        <button type="button" onClick={() => setSidePanel((current) => current === 'people' ? '' : 'people')} aria-label="Toggle people panel" aria-pressed={sidePanel === 'people'} className={"flex h-10 w-10 items-center justify-center rounded-full border sm:h-11 sm:w-11 " + (sidePanel === 'people' ? 'border-emerald-300/30 bg-emerald-700 text-white dark:bg-emerald-600' : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]')}><Users size={17} /></button>
        <button type="button" onClick={() => setSidePanel((current) => current === 'chat' ? '' : 'chat')} aria-label="Toggle meeting chat" aria-pressed={sidePanel === 'chat'} className={"flex h-11 w-11 items-center justify-center rounded-full border " + (sidePanel === 'chat' ? 'border-emerald-300/30 bg-emerald-700 text-white dark:bg-emerald-600' : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]')}><MessageCircle size={17} /></button>
        <button type="button" onClick={() => void leaveCall()} disabled={leaving} aria-label="Leave call" className="flex h-11 items-center justify-center gap-2 rounded-full bg-red-600 px-4 text-xs font-black text-white hover:bg-red-700 disabled:opacity-60">{leaving ? <LoaderCircle size={16} className="animate-spin" /> : <PhoneOff size={16} />} <span className="hidden sm:inline">{leaving ? 'Leaving…' : 'Leave'}</span></button>
        {isHost && <button type="button" onClick={() => void endMeetingForEveryone()} disabled={leaving} aria-label="End meeting for everyone" title="End meeting for everyone" className="flex h-11 items-center justify-center gap-2 rounded-full border border-red-700 bg-red-800 px-3 text-[10px] font-black text-white hover:bg-red-900 disabled:opacity-60"><PhoneOff size={15} /><span className="hidden sm:inline">End for all</span></button>}
        {!screenShareAvailable && <span className="basis-full text-center text-[9px] leading-3 text-slate-500 dark:text-white/50">Screen sharing is unavailable on this device. Use the VikaTech desktop app or a desktop browser to present.</span>}
      </footer>
    </section>
  );
}
