'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  Check,
  Copy,
  Download,
  FileText,
  LoaderCircle,
  Mic,
  MicOff,
  MessageCircle,
  MonitorUp,
  Paperclip,
  PhoneOff,
  Send,
  Smile,
  Users,
  Video,
  VideoOff,
  VolumeX,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { meetingRtcTopic } from '@/lib/adminMeetings';

const MAX_SHARED_FILE_BYTES = 8 * 1024 * 1024;
const FILE_CHUNK_BYTES = 12 * 1024;
const DEFAULT_AVATAR_ID = '1f9d1';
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
    if (sharing) {
      encoding.maxBitrate = 1_200_000;
      encoding.maxFramerate = 15;
    } else {
      delete encoding.maxBitrate;
      delete encoding.maxFramerate;
    }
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

function VideoFeed({ stream, muted = false, audioEnabled = true, label, avatarId, reactionId, cameraOff = false, fullScreen = false, compact = false, screenShare = false, className = '' }) {
  const videoRef = useRef(null);
  const speaking = useSpeakingIndicator(stream, audioEnabled);
  useEffect(() => {
    if (videoRef.current && videoRef.current.srcObject !== stream) videoRef.current.srcObject = stream || null;
  }, [stream]);

  return (
    <div className={`relative flex min-w-0 items-center justify-center overflow-hidden border border-slate-200 bg-slate-200 transition-[border-color,box-shadow,transform] duration-300 ease-out dark:border-white/10 dark:bg-[#202630] ${speaking ? 'border-emerald-400 shadow-[0_0_0_2px_rgba(52,211,153,0.5)]' : ''} ${compact ? 'aspect-video min-h-[84px] w-36 flex-none rounded-xl sm:min-h-[104px] lg:w-full' : fullScreen ? 'h-full min-h-0 rounded-xl sm:rounded-2xl' : 'aspect-video min-h-[180px] rounded-2xl'} ${className}`}>
      {stream && <video ref={videoRef} autoPlay playsInline muted={muted} className={`absolute inset-0 h-full w-full ${screenShare ? 'object-contain bg-[#0b0d10]' : 'object-cover'} transition-opacity ${cameraOff ? 'opacity-0' : 'opacity-100'}`} />}
      {(!stream || cameraOff) && <div className={`relative flex h-16 w-16 items-center justify-center rounded-full bg-slate-300 text-xl font-black text-slate-700 transition-[box-shadow,transform] duration-300 dark:bg-white/10 dark:text-white ${speaking ? 'scale-105 animate-pulse ring-4 ring-emerald-400/70 shadow-[0_0_30px_rgba(52,211,153,0.45)]' : ''}`}>
        {speaking && <span className="absolute -inset-2 rounded-full border-2 border-emerald-400/70 animate-ping" />}
        <AvatarImage id={avatarId} size={64} className="relative z-10 h-16 w-16" />
      </div>}
      {reactionId && VALID_REACTION_IDS.has(reactionId) && <span className="pointer-events-none absolute right-3 top-3 z-20 flex h-16 w-16 items-center justify-center rounded-full bg-black/35 p-2 shadow-lg backdrop-blur-sm meeting-reaction-pop"><Image src={`/meeting/reactions/${reactionId}.svg`} width={48} height={48} unoptimized alt="" aria-hidden="true" /></span>}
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
  onNotice,
  onCopyLink,
  fullScreen = false,
}) {
  const [localStream, setLocalStream] = useState(null);
  const [remoteFeeds, setRemoteFeeds] = useState({});
  const [remotePeople, setRemotePeople] = useState([]);
  const [remoteCameraStates, setRemoteCameraStates] = useState({});
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [cameraPending, setCameraPending] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [avatarId, setAvatarId] = useState(DEFAULT_AVATAR_ID);
  const [avatarLoaded, setAvatarLoaded] = useState(false);
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [reactionByUser, setReactionByUser] = useState({});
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
  const lastVideoTapRef = useRef(0);
  const fullscreenToggleAtRef = useRef(0);
  const connectionsRef = useRef(new Map());
  const transfersRef = useRef(new Map());
  const attachmentUrlsRef = useRef(new Set());
  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const cameraTrackRef = useRef(null);
  const screenTrackRef = useRef(null);
  const canManageRef = useRef(canManage);
  const cameraEnabledRef = useRef(cameraEnabled);
  const sharingScreenRef = useRef(sharingScreen);
  const avatarIdRef = useRef(avatarId);
  const reactionTimersRef = useRef(new Map());
  const showReactionRef = useRef(null);
  const localStreamRef = useRef(null);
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
  showReactionRef.current = (userId, reactionId) => {
    if (!userId || !VALID_REACTION_IDS.has(reactionId)) return;
    const oldTimer = reactionTimersRef.current.get(userId);
    if (oldTimer) window.clearTimeout(oldTimer);
    setReactionByUser((current) => ({ ...current, [userId]: reactionId }));
    const timer = window.setTimeout(() => {
      setReactionByUser((current) => {
        if (current[userId] !== reactionId) return current;
        const next = { ...current };
        delete next[userId];
        return next;
      });
      reactionTimersRef.current.delete(userId);
    }, 1800);
    reactionTimersRef.current.set(userId, timer);
  };
  localStreamRef.current = localStream;
  onConnectedRef.current = onConnected;
  onLeaveRef.current = onLeave;

  useEffect(() => () => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraTrackRef.current?.stop();
    screenTrackRef.current?.stop();
    for (const timer of reactionTimersRef.current.values()) window.clearTimeout(timer);
    reactionTimersRef.current.clear();
    for (const url of attachmentUrlsRef.current) URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  const startMedia = async (withVideo = true) => {
    setJoining(true);
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo });
      try {
        const response = await fetch('/api/admin/meet/ice', { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
        if (response.ok) {
          const result = await response.json();
          if (Array.isArray(result.iceServers) && result.iceServers.length) setIceServers(result.iceServers);
          setTurnConfigured(Boolean(result.turnConfigured));
        }
      } catch {
        setError('Using basic network traversal. Cross-network calls may need TURN server configuration.');
      }
      cameraTrackRef.current = stream.getVideoTracks()[0] || null;
      localStreamRef.current = stream;
      setLocalStream(stream);
      setCameraEnabled(Boolean(cameraTrackRef.current));
      cameraEnabledRef.current = Boolean(cameraTrackRef.current);
      setMicEnabled(stream.getAudioTracks().some((track) => track.enabled));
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
      : 'Meeting connection failed: these networks need a TURN relay. Configure TURN_URL and TURN_SECRET on the VikaTech server.';

    const restartIce = async (remoteId, record) => {
      if (!live || !record || record.restartAttempts >= 1) {
        if (live) setError(connectionFailureMessage());
        return;
      }
      record.restartAttempts += 1;
      setError('Meeting connection interrupted. Trying one network reconnectâ€¦');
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
      if (screenTrackRef.current) void setVideoSenderShareLimits(record.videoSender, true);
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
            setError('Meeting connection interrupted. Asking the other device to retryâ€¦');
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
          cameraEnabled: person?.cameraEnabled !== false,
          sharingScreen: person?.sharingScreen === true,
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
        if (typeof payload.sharingScreen === 'boolean') {
          setRemotePeople((current) => current.map((person) => person.id === remoteId ? { ...person, sharingScreen: payload.sharingScreen } : person));
        }
        if (VALID_AVATAR_IDS.has(payload.avatarId)) {
          setRemotePeople((current) => current.map((person) => person.id === remoteId ? { ...person, avatarId: payload.avatarId } : person));
        }
      })
      .on('broadcast', { event: 'mute-all' }, ({ payload }) => {
        if (!live || payload?.from === String(currentUser.id)) return;
        localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = false; });
        setMicEnabled(false);
        setError('The meeting host muted everyone. Turn your microphone back on when you are ready.');
      })
      .on('broadcast', { event: 'reaction' }, ({ payload }) => {
        if (live && payload?.from && payload.from !== String(currentUser.id)) {
          showReactionRef.current?.(String(payload.from), payload.reactionId);
        }
      })
      .on('broadcast', { event: 'room-ended' }, () => {
        if (live) {
          setError('The host ended this meeting.');
          window.setTimeout(() => onLeaveRef.current?.(), 1200);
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
            cameraEnabled: cameraEnabledRef.current,
            sharingScreen: sharingScreenRef.current,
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
    setMicEnabled(next);
  };

  const announceMediaState = (videoEnabled, isSharing = sharingScreenRef.current) => {
    const channel = channelRef.current;
    if (!channel) return;
    void channel.send({
      type: 'broadcast',
      event: 'media-state',
      payload: {
        from: String(currentUser.id),
        cameraEnabled: videoEnabled,
        sharingScreen: isSharing,
        avatarId: avatarIdRef.current,
      },
    });
    void channel.track({
      userId: String(currentUser.id),
      name: currentUser.name || currentUser.email,
      email: currentUser.email,
      avatarId: avatarIdRef.current,
      cameraEnabled: videoEnabled,
      sharingScreen: isSharing,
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

      const cameraStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const nextCamera = cameraStream.getVideoTracks()[0];
      newlyRequestedTrack = nextCamera;
      if (!nextCamera) throw new Error('No camera was returned by the browser.');
      if (!sharingScreen) {
        await Promise.all([...connectionsRef.current.values()].map((record) => record.videoSender?.replaceTrack(nextCamera)));
      }
      cameraTrackRef.current = nextCamera;
      const activeVideo = sharingScreen ? screenTrackRef.current : nextCamera;
      const nextStream = new MediaStream([...audioTracks, ...(activeVideo ? [activeVideo] : [])]);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      setCameraEnabled(true);
      cameraEnabledRef.current = true;
      announceMediaState(true, sharingScreen);
    } catch (failure) {
      if (newlyRequestedTrack && cameraTrackRef.current !== newlyRequestedTrack) newlyRequestedTrack.stop();
      setError(failure.name === 'NotAllowedError' ? 'Camera access was blocked. Allow camera access and try again.' : failure.message || 'Could not change the camera state.');
    } finally {
      setCameraPending(false);
    }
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
    setReactionPickerOpen(false);
    showReactionRef.current?.(String(currentUser.id), reactionId);
    try {
      if (!channelRef.current) throw new Error('Join the meeting before sending a reaction.');
      await channelRef.current.send({
        type: 'broadcast',
        event: 'reaction',
        payload: { from: String(currentUser.id), reactionId },
      });
    } catch (failure) {
      setError(failure.message || 'Could not send that reaction.');
    }
  };

  useEffect(() => {
    const channel = channelRef.current;
    if (!channel) return;
    const payload = {
      from: String(currentUser.id),
      cameraEnabled: cameraEnabledRef.current,
      sharingScreen: sharingScreenRef.current,
      avatarId,
    };
    void channel.send({ type: 'broadcast', event: 'media-state', payload });
    void channel.track({
      userId: String(currentUser.id),
      name: currentUser.name || currentUser.email,
      email: currentUser.email,
      avatarId,
      cameraEnabled: cameraEnabledRef.current,
      sharingScreen: sharingScreenRef.current,
      joinedAt: new Date().toISOString(),
    });
  }, [avatarId, currentUser?.email, currentUser?.id, currentUser?.name]);

  const toggleScreenShare = async () => {
    if (!localStream) return;
    if (sharingScreen) {
      screenTrackRef.current?.stop();
      return;
    }
    setSharingPending(true);
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 15 } },
        audio: false,
      });
      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) return;
      screenTrack.contentHint = 'detail';
      await screenTrack.applyConstraints({
        width: { max: 1280 },
        height: { max: 720 },
        frameRate: { max: 15 },
      }).catch(() => {});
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
      onNotice?.('Screen sharing is set to 720p at 15 fps to keep older laptops responsive. Your camera is paused while presenting.');
      screenTrack.onended = () => {
        for (const record of connectionsRef.current.values()) {
          void record.videoSender?.replaceTrack(cameraTrackRef.current || null).catch(() => {});
          if (record.videoSender) void setVideoSenderShareLimits(record.videoSender, false);
        }
        const cameraTrack = cameraTrackRef.current;
        const nextLocalStream = new MediaStream([...(localStreamRef.current || localStream).getAudioTracks(), ...(cameraTrack ? [cameraTrack] : [])]);
        localStreamRef.current = nextLocalStream;
        setLocalStream(nextLocalStream);
        screenTrackRef.current = null;
        setSharingScreen(false);
        sharingScreenRef.current = false;
        announceMediaState(Boolean(cameraTrack), false);
      };
    } catch (failure) {
      screenTrackRef.current?.stop();
      screenTrackRef.current = null;
      setSharingScreen(false);
      if (failure.name !== 'NotAllowedError') setError(failure.message || 'Screen sharing could not start.');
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
    if (canManage) {
      try { await channelRef.current?.send({ type: 'broadcast', event: 'room-ended', payload: { hostId: currentUser.id } }); } catch {}
    }
    try { await channelRef.current?.untrack(); } catch {}
    await onLeave?.();
  };


  const remoteTiles = useMemo(() => Object.entries(remoteFeeds), [remoteFeeds]);
  const totalPeople = 1 + remotePeople.length;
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
          <div className="flex shrink-0 items-center gap-2"><button type="button" onClick={() => void copyInvite()} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-bold text-slate-700 hover:bg-white dark:border-white/15 dark:text-white/80 dark:hover:bg-white/5"><Copy size={14} /> {copied ? 'Copied' : 'Copy invite'}</button></div>
        </div>
        <div className={fullScreen ? 'grid min-h-0 flex-1 gap-3 overflow-hidden p-3 sm:gap-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_320px]' : 'grid gap-6 p-4 sm:p-7 lg:grid-cols-[minmax(0,1fr)_290px]'}>
          <div className={fullScreen ? 'flex min-h-0 flex-col items-center justify-center overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 text-center dark:border-white/10 dark:bg-[#202630] sm:p-8' : 'flex min-h-[340px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white p-6 text-center dark:border-white/10 dark:bg-[#202630]'}>
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-100 text-emerald-800 dark:bg-[#283c34] dark:text-emerald-300"><Video size={27} /></div>
            <h3 className="mt-4 text-lg font-black">Ready to join?</h3>
            <p className="mt-1 max-w-sm text-xs leading-5 text-slate-600 dark:text-white/55">Your microphone and camera will be requested when you join. You can turn them off at any time.</p>
            {error && <p role="alert" className="mt-4 max-w-md rounded-xl border border-red-300 bg-red-50 p-3 text-xs leading-5 text-red-800 dark:border-red-400/25 dark:bg-red-400/10 dark:text-red-200">{error}</p>}
            <div className="mt-4 w-full max-w-md"><p className="mb-2 text-[10px] font-black uppercase tracking-[.15em] text-slate-500 dark:text-white/45">Choose your meeting avatar</p><div className="flex flex-wrap justify-center gap-2">{MEETING_AVATARS.map((avatar) => <button key={avatar.id} type="button" onClick={() => setAvatarId(avatar.id)} aria-label={`Choose ${avatar.label} avatar`} aria-pressed={avatarId === avatar.id} className={`flex h-11 w-11 items-center justify-center rounded-2xl border transition duration-200 hover:-translate-y-0.5 hover:scale-110 active:scale-95 ${avatarId === avatar.id ? 'border-emerald-500 bg-emerald-100 shadow-[0_0_0_3px_rgba(16,185,129,.2)] dark:bg-emerald-500/15' : 'border-slate-200 bg-slate-50 hover:bg-white dark:border-white/10 dark:bg-white/[.04] dark:hover:bg-white/10'}`}><AvatarImage id={avatar.id} size={30} className="h-[30px] w-[30px]" /></button>)}</div></div>
            <div className="mt-5 flex flex-wrap justify-center gap-2"><button type="button" onClick={() => void startMedia(true)} disabled={joining || leaving} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-700 px-5 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-60 dark:bg-[#31866b] dark:hover:bg-[#3a9Û´òÚ$z{-®éÜj×ˆYY][™ÏËœİ]\ÈOOH	Û]™IÈ	‰ˆ[YÈšZØSYY][™Ô›ÛÛH[ØÜ™Y[ˆYY][™Ï^Ü›ÛÛ_Hİ\œ™[\Ù\^Øİ\œ™[\Ù\ŸHXØÙ\ÜÕÚÙ[^ØXØÙ\ÜÕÚÙ[ŸH\ÒÜİ^Ú\ÒÜİHØ[“X[˜YÙO^ØØ[“X[˜YÙ_H[š]Y\Ï^Ö×_H[š]Tİ]\Ù\Ï^Şß_HÛ’[š]O^Ê
HOˆß_HÛ“X]™O^ÛX]™SYY][™ßHÛÛÜS[šÏ^ØÛÜS[šßHÏ‚ˆˆYÉÙ[™Y	Ë	ØØ[˜Ù[Y	×Kš[˜ÛY\ÊYY][™ÏËœİ]\ÊHÈÙXİ[ÛˆÛ\ÜÓ˜[YOH›^X]]È]LLˆX^]Ë[È›İ[™YLŞ›Ü™\ˆ›Ü™\‹X›Ü™\ˆ™ËXØ\™Mˆ^XÙ[\ˆÚYİË\ÛHÜ[ˆÛ\ÜÓ˜[YOH›^X]]È›^LLˆËLLˆ][\ËXÙ[\ˆ\İYKXÙ[\ˆ›İ[™YL™Ë\Û]KMLÌL^\Û]KMLÛ™HÚ^™O^ÌŒHÏÜÜ[HÛ\ÜÓ˜[YOH›]M^[È›ÛX›XÚÈÛYÈ	Ö[İHYHYY][™ÉÈˆ	Õ\ÈYY][™È\È[™Y	ßOÚOÛ\ÜÓ˜[YOH›]Lˆ^^ÈXY[™ËMH^]^[]]Y•HYY][™ÈYÙHØ[ˆ™HÛÜÙYˆ[İ\ˆYY][™ÈY\ÜØYÙ\È[™Ú\™Yš[\È\™H[\Ü˜\H[™\™H›İØ]™YÜ[šÈ™YH‹ØYZ[ˆˆÛ\ÜÓ˜[YOH›]MH[›[™KY›^Z[‹ZLL][\ËXÙ[\ˆØ\Lˆ›İ[™Y^›Ü™\ˆ›Ü™\‹X›Ü™\ˆM^^È›ÛX›XÚÈ\œ›İÓYÚ^™O^ÌMHÏˆ˜XÚÈÈYZ[Ó[šÏÜÙXİ[Û‚ˆˆÙXİ[ÛˆÛ\ÜÓ˜[YOH›^X]]È]LLˆX^]Ë^›İ[™YLŞ›Ü™\ˆ›Ü™\‹X›Ü™\ˆ™ËXØ\™Mˆ^XÙ[\ˆÚYİË\ÛHÛNœNÜ[ˆÛ\ÜÓ˜[YOH›^X]]È›^LLˆËLLˆ][\ËXÙ[\ˆ\İYKXÙ[\ˆ›İ[™YL™Ë\ÚŞKMLÌL^\ÚŞKMÌ\šÎ^\ÚŞKLÌØ[[™\‘^\ÈÚ^™O^ÌŒŸHÏÜÜ[Û\ÜÓ˜[YOH›]M^VÌLH›ÛX›XÚÈ\\˜Ø\ÙH˜XÚÚ[™ËVËŒN[WH^\ÚŞKMÌ\šÎ^\ÚŞKLÌÛYY][™ÏËœİ]\ÈOOH	ÜØÚY[Y	ÈÈ	ÔØÚY[YYY][™ÉÈˆ	ÓYY][™È›İİ\Y	ßOÜHÛ\ÜÓ˜[YOH›]LH^^›ÛX›XÚÈÛYY][™ÏË]_OÚOÛ\ÜÓ˜[YOH›]Lˆ^^È^]^[]]YÛYY][™ÏËœØÚY[YØ]È\Ü^U[YJYY][™ËœØÚY[YØ]
Hˆ	ÕØZ][™È›ÜˆHÜİÈÜ[ˆH›ÛÛK‰ßOÜ‚ˆÙ\œ›Üˆ	‰ˆ›ÛOH˜[\ˆÛ\ÜÓ˜[YOH›]M›İ[™Y^›Ü™\ˆ›Ü™\‹\™YMLÌH™Ë\™YMLÖËŒ—HLÈ^^È^\™YMÌ\šÎ^\™YLÌÙ\œ›ÜŸOÜŸBˆÚ\ÒÜİÈ]Ûˆ\OH˜]Ûˆˆ\ØX›Y^Ğ›ÛÛX[Š\ŞJ_HÛÛXÚÏ^Ê
HOˆ›ÚYİ\ØÚY[YYY][™Ê
_HÛ\ÜÓ˜[YOH›]MH[›[™KY›^Z[‹ZLLH][\ËXÙ[\ˆ\İYKXÙ[\ˆØ\Lˆ›İ[™Y^™ËXXØÙ[MH^^È›ÛX›XÚÈ^Vİ˜\ŠKX‹]^
WH\ØX›Y›ÜXÚ]KMŒØ\ŞHÈØY\Ú\˜ÛHÚ^™O^ÌM_HÛ\ÜÓ˜[YOH˜[š[X]K\Ü[ˆˆÏˆˆšY[ÈÚ^™O^ÌM_HÏŸHØ\ŞHÈ	Ôİ\[™ø )‰Èˆ	Ôİ\YY][™ÉßOØ]ÛˆˆÛ\ÜÓ˜[YOH›]MH[›[™KY›^][\ËXÙ[\ˆØ\Lˆ›İ[™Y^›Ü™\ˆ›Ü™\‹X›Ü™\ˆ™ËX˜XÚÙÜ›İ[™MKLÈ^^È›ÛX›Û^]^[]]YØY\Ú\˜ÛHÚ^™O^ÌMHÛ\ÜÓ˜[YOH˜[š[X]K\Ü[ˆˆÏˆØZ][™È›ÜˆHÜİÈİ\ÜŸBˆÜÙXİ[ÛŸBˆÙ]‚ˆÛXZ[‚ˆ
NÂŸB