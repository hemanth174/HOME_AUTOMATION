'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { meetingRtcTopic } from '@/lib/adminMeetings';

const MAX_SHARED_FILE_BYTES = 8 * 1024 * 1024;
const FILE_CHUNK_BYTES = 12 * 1024;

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
  while (dataChannel.readyState === 'open' && dataChannel.bufferedAmount > 512 * 1024) {
    await new Promise((resolve) => {
      const interval = window.setInterval(() => {
        if (dataChannel.readyState !== 'open' || dataChannel.bufferedAmount <= 256 * 1024) {
          window.clearInterval(interval);
          resolve();
        }
      }, 40);
    });
  }
  if (dataChannel.readyState !== 'open') return false;
  dataChannel.send(JSON.stringify(payload));
  return true;
}

function rtcConfiguration(iceServers) {
  return { iceServers };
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
    let animationFrame = 0;
    let disposed = false;
    let activeUntil = 0;
    let lastSample = 0;

    try {
      audioContext = new AudioContextClass();
      source = audioContext.createMediaStreamSource(new MediaStream(tracks));
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.72;
      silentGain = audioContext.createGain();
      silentGain.gain.value = 0;
      source.connect(analyser);
      analyser.connect(silentGain);
      silentGain.connect(audioContext.destination);
      const samples = new Uint8Array(analyser.fftSize);

      const sampleAudio = (now) => {
        if (disposed) return;
        animationFrame = window.requestAnimationFrame(sampleAudio);
        if (now - lastSample < 90) return;
        lastSample = now;
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) {
          const amplitude = (sample - 128) / 128;
          energy += amplitude * amplitude;
        }
        if (Math.sqrt(energy / samples.length) > 0.045) activeUntil = now + 260;
        const next = now < activeUntil;
        setSpeaking((current) => current === next ? current : next);
      };

      void audioContext.resume().catch(() => {});
      animationFrame = window.requestAnimationFrame(sampleAudio);
    } catch {
      setSpeaking(false);
      return undefined;
    }

    return () => {
      disposed = true;
      window.cancelAnimationFrame(animationFrame);
      source?.disconnect();
      analyser?.disconnect();
      silentGain?.disconnect();
      if (audioContext?.state !== 'closed') void audioContext?.close().catch(() => {});
    };
  }, [audioEnabled, stream]);

  return speaking;
}

function VideoFeed({ stream, muted = false, audioEnabled = true, label, avatar, cameraOff = false, fullScreen = false }) {
  const videoRef = useRef(null);
  const speaking = useSpeakingIndicator(stream, audioEnabled);
  useEffect(() => {
    if (videoRef.current && videoRef.current.srcObject !== stream) videoRef.current.srcObject = stream || null;
  }, [stream]);

  return (
    <div className={`relative flex min-w-0 items-center justify-center overflow-hidden border border-slate-200 bg-slate-200 transition-[border-color,box-shadow,transform] duration-300 ease-out dark:border-white/10 dark:bg-[#202630] ${speaking ? 'border-emerald-400 shadow-[0_0_0_2px_rgba(52,211,153,0.5)]' : ''} ${fullScreen ? 'h-full min-h-0 rounded-xl sm:rounded-2xl' : 'aspect-video min-h-[180px] rounded-2xl'}`}>
      {stream && <video ref={videoRef} autoPlay playsInline muted={muted} className={`absolute inset-0 h-full w-full object-cover transition-opacity ${cameraOff ? 'opacity-0' : 'opacity-100'}`} />}
      {(!stream || cameraOff) && <div className={`relative flex h-16 w-16 items-center justify-center rounded-full bg-slate-300 text-xl font-black text-slate-700 transition-[box-shadow,transform] duration-300 dark:bg-white/10 dark:text-white ${speaking ? 'scale-105 animate-pulse ring-4 ring-emerald-400/70 shadow-[0_0_30px_rgba(52,211,153,0.45)]' : ''}`}>
        {speaking && <span className="absolute -inset-2 rounded-full border-2 border-emerald-400/70 animate-ping" />}
        <span className="relative z-10">{avatar}</span>
      </div>}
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
  const isHostRef = useRef(isHost);
  const cameraEnabledRef = useRef(cameraEnabled);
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

  useEffect(() => { isHostRef.current = isHost; }, [isHost]);
  useEffect(() => { cameraEnabledRef.current = cameraEnabled; }, [cameraEnabled]);
  localStreamRef.current = localStream;
  onConnectedRef.current = onConnected;
  onLeaveRef.current = onLeave;

  useEffect(() => () => {
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraTrackRef.current?.stop();
    screenTrackRef.current?.stop();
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
      if (existing && existing.pc.signalingState !== 'closed') return existing.pc;

      const pc = new RTCPeerConnection(rtcConfiguration(iceServers));
      const record = { pc, remoteName, pendingCandidates: [], dataChannel: null, videoSender: null };
      connectionsRef.current.set(remoteId, record);
      const stream = localStreamRef.current;
      stream?.getAudioTracks().forEach((track) => pc.addTrack(track, stream));
      const localVideoTrack = screenTrackRef.current || cameraTrackRef.current;
      const videoTransceiver = localVideoTrack
        ? pc.addTransceiver(localVideoTrack, { direction: 'sendrecv', streams: stream ? [stream] : [] })
        : pc.addTransceiver('video', { direction: 'sendrecv' });
      record.videoSender = videoTransceiver.sender;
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
          setError('A connection failed. Check the network or configure a TURN server for cross-network calls.');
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
        return [{ id, name: person?.name || 'VikaTech teammate', email: person?.email || '', cameraEnabled: person?.cameraEnabled !== false }];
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
        if (payload?.from && typeof payload.cameraEnabled === 'boolean') {
          setRemoteCameraStates((current) => ({ ...current, [String(payload.from)]: payload.cameraEnabled }));
        }
      })
      .on('broadcast', { event: 'room-ended' }, () => {
        if (live && !isHostRef.current) {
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
            cameraEnabled: cameraEnabledRef.current,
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

  const announceVideoState = (videoEnabled) => {
    const channel = channelRef.current;
    if (!channel) return;
    void channel.send({
      type: 'broadcast',
      event: 'media-state',
      payload: { from: String(currentUser.id), cameraEnabled: videoEnabled },
    });
    void channel.track({
      userId: String(currentUser.id),
      name: currentUser.name || currentUser.email,
      email: currentUser.email,
      cameraEnabled: videoEnabled,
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
        announceVideoState(Boolean(activeVideo));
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
      announceVideoState(true);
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
      await Promise.all([...connectionsRef.current.values()]
        .map((record) => record.dataChannel)
        .filter((dataChannel) => dataChannel?.readyState === 'open')
        .map((dataChannel) => sendData(dataChannel, { type: 'chat', message })));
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
        await sendData(dataChannel, metadata);
        for (let index = 0; index < totalChunks; index += 1) {
          const chunk = bytes.subarray(index * FILE_CHUNK_BYTES, (index + 1) * FILE_CHUNK_BYTES);
          if (!await sendData(dataChannel, { type: 'file-chunk', id, index, data: bytesToBase64(chunk) })) break;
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

  const toggleScreenShare = async () => {
    if (!localStream) return;
    if (sharingScreen) {
      screenTrackRef.current?.stop();
      return;
    }
    setSharingPending(true);
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) return;
      screenTrackRef.current = screenTrack;
      await Promise.all([...connectionsRef.current.values()].map((record) => record.videoSender?.replaceTrack(screenTrack)));
      const nextStream = new MediaStream([...(localStreamRef.current || localStream).getAudioTracks(), screenTrack]);
      localStreamRef.current = nextStream;
      setLocalStream(nextStream);
      setSharingScreen(true);
      announceVideoState(true);
      screenTrack.onended = () => {
        const cameraTrack = cameraTrackRef.current;
        for (const record of connectionsRef.current.values()) {
          void record.videoSender?.replaceTrack(cameraTrack || null).catch(() => {});
        }
        const nextLocalStream = new MediaStream([...(localStreamRef.current || localStream).getAudioTracks(), ...(cameraTrack ? [cameraTrack] : [])]);
        localStreamRef.current = nextLocalStream;
        setLocalStream(nextLocalStream);
        screenTrackRef.current = null;
        setSharingScreen(false);
        announceVideoState(Boolean(cameraTrack));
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
    if (isHost) {
      try { await channelRef.current?.send({ type: 'broadcast', event: 'room-ended', payload: { hostId: currentUser.id } }); } catch {}
    }
    try { await channelRef.current?.untrack(); } catch {}
    await onLeave?.();
  };


  const remoteTiles = useMemo(() => Object.entries(remoteFeeds), [remoteFeeds]);
  const totalPeople = 1 + remoteTiles.length;
  const panelOpen = Boolean(sidePanel);
  const isOwnMessage = (message) => message.senderId === currentUser.id;
  const videoTileColumns = fullScreen ? (totalPeople <= 1 ? 1 : totalPeople <= 4 ? 2 : 3) : (remoteTiles.length < 2 ? 1 : remoteTiles.length < 5 ? 2 : 3);
  const videoTileRows = Math.ceil(totalPeople / videoTileColumns);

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
            <div className="mt-5 flex flex-wrap justify-center gap-2"><button type="button" onClick={() => void startMedia(true)} disabled={joining || leaving} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-700 px-5 text-xs font-black text-white hover:bg-emerald-800 disabled:opacity-60 dark:bg-[#31866b] dark:hover:bg-[#3a9d7e]">{joining ? <LoaderCircle size={15} className="animate-spin" /> : <Video size={15} />} Join with mic &amp; camera</button><button type="button" onClick={() => void startMedia(false)} disabled={joining || leaving} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-300 px-4 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-white/15 dark:text-white/80 dark:hover:bg-white/5">{joining ? <LoaderCircle size={14} className="animate-spin" /> : null} Join audio only</button></div>
            <button type="button" onClick={() => void leaveCall()} disabled={leaving || joining} className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-white/55 dark:hover:bg-white/5 dark:hover:text-white">{leaving ? <LoaderCircle size={13} className="animate-spin" /> : <PhoneOff size={13} />} Leave without joining</button>
          </div>
          <aside className={fullScreen ? 'min-h-0 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#191f27]' : 'rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#191f27]'}>
            <div className="flex items-center justify-between"><h3 className="text-sm font-black">People</h3><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-700 dark:bg-white/10 dark:text-white">{1 + remotePeople.length}</span></div>
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-slate-100 p-3 dark:bg-white/[.04]"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-violet-100 text-[11px] font-black text-violet-900 dark:bg-[#6c596f] dark:text-white">{initials(currentUser.name, currentUser.email)}</span><div className="min-w-0"><p className="truncate text-xs font-bold">{currentUser.name || currentUser.email} (you)</p><p className="text-[10px] text-slate-500 dark:text-white/45">{isHost ? 'Meeting host' : 'Joining'}</p></div></div>
            {remotePeople.map((person) => <div key={person.id} className="mt-2 flex items-center gap-3 rounded-xl bg-slate-100 p-3 dark:bg-white/[.04]"><span className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-100 text-[11px] font-black text-sky-900 dark:bg-[#3b6176] dark:text-white">{initials(person.name, person.email)}</span><div className="min-w-0"><p className="truncate text-xs font-bold">{person.name}</p><p className="text-[10px] text-slate-500 dark:text-white/45">In the call</p></div></div>)}
          </aside>
        </div>
        <p className="border-t border-slate-200 px-5 py-3 text-[10px] leading-4 text-slate-500 dark:border-white/10 dark:text-white/45">Video and chat are live between participants. {turnConfigured ? 'TURN relay is configured for cross-network calls.' : 'Calls across restrictive networks need TURN_URL and TURN_SECRET configured on the server.'}</p>
      </section>
    );
  }

  return (
    <section ref={roomSectionRef} className={fullScreen ? 'flex h-full min-h-0 w-full flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#12171e] dark:text-white' : 'overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 text-slate-900 shadow-2xl dark:border-[#252c35] dark:bg-[#12171e] dark:text-white'} aria-label="VikaTech meeting call">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 dark:border-white/10 sm:px-5">
        <div className="min-w-0"><p className="text-[9px] font-black uppercase tracking-[.2em] text-slate-500 dark:text-[#91a0b2]">VikaTech call · {totalPeople} {totalPeople === 1 ? 'person' : 'people'}</p><h2 className="mt-0.5 truncate text-sm font-black">{meeting.title}</h2></div>
        <div className="flex shrink-0 items-center gap-2"><button type="button" onClick={() => void copyInvite()} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-300 px-3 text-[11px] font-bold text-slate-700 hover:bg-white dark:border-white/15 dark:text-white/75 dark:hover:bg-white/5"><Copy size={13} /> {copied ? 'Copied' : 'Copy invite'}</button></div>
      </header>

      <div className={fullScreen ? `relative grid min-h-0 min-w-0 flex-1 gap-2 overflow-hidden p-2 transition-[grid-template-columns] duration-300 ease-in-out sm:gap-3 sm:p-4 ${panelOpen ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}` : `grid min-h-[430px] gap-3 p-3 transition-[grid-template-columns] duration-300 ease-in-out sm:p-4 ${panelOpen ? 'lg:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
        <div onDoubleClick={() => void toggleRoomFullscreen()} onTouchEnd={handleVideoTouchEnd} className={fullScreen ? 'relative grid h-full min-h-0 min-w-0 content-center gap-2 overflow-hidden touch-manipulation transition-[grid-template-columns,grid-template-rows] duration-300 ease-in-out sm:gap-3' : 'grid content-center gap-3 touch-manipulation transition-[grid-template-columns,grid-template-rows] duration-300 ease-in-out'} style={{ gridTemplateColumns: `repeat(${videoTileColumns}, minmax(0, 1fr))`, ...(fullScreen ? { gridTemplateRows: `repeat(${videoTileRows}, minmax(0, 1fr))` } : {}) }}>
          <VideoFeed fullScreen={fullScreen} stream={localStream} muted audioEnabled={micEnabled} label={(currentUser.name || currentUser.email) + (isHost ? ' · Host' : ' · You')} avatar={initials(currentUser.name, currentUser.email)} cameraOff={!cameraEnabled && !sharingScreen} />
          {remoteTiles.map(([id, participant]) => <VideoFeed fullScreen={fullScreen} key={id} stream={participant.stream} label={participant.name} avatar={initials(participant.name)} cameraOff={remoteCameraStates[id] === false} />)}
          {remoteTiles.length === 0 && fullScreen && <div className="pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1.5 text-[10px] font-bold text-white backdrop-blur">Waiting for your team to join</div>}
          {!fullScreen && remoteTiles.length === 0 && <div className="flex aspect-video min-h-[180px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-5 text-center dark:border-white/15 dark:bg-[#1b2129]"><Users size={22} className="text-slate-400 dark:text-white/35" /><p className="mt-2 text-xs font-bold text-slate-700 dark:text-white/75">Waiting for your team</p><p className="mt-1 text-[10px] text-slate-500 dark:text-white/40">Invite an admin to join the room.</p></div>}
        </div>

        {panelOpen && <aside className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white animate-slide-up transition-[opacity,transform] duration-300 ease-out dark:border-white/10 dark:bg-[#191f27] ${fullScreen ? 'absolute inset-x-2 bottom-2 top-1/4 z-20 shadow-2xl lg:relative lg:inset-auto lg:col-start-2 lg:row-start-1 lg:w-[320px]' : 'min-h-[300px]'}`}>
          {fullScreen && <div className="flex h-5 shrink-0 items-center justify-center lg:hidden" onTouchStart={(event) => { panelDragStartRef.current = event.touches[0]?.clientY || 0; }} onTouchEnd={(event) => { const endY = event.changedTouches[0]?.clientY || 0; if (endY - panelDragStartRef.current > 60) setSidePanel(''); panelDragStartRef.current = 0; }}><span className="h-1 w-10 rounded-full bg-slate-300 dark:bg-white/25" /></div>}
          <div className="flex items-center justify-between border-b border-slate-200 p-2.5 dark:border-white/10"><div className="flex gap-1"><button type="button" onClick={() => setSidePanel('people')} aria-pressed={sidePanel === 'people'} className={"inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-black " + (sidePanel === 'people' ? 'bg-slate-200 text-slate-900 dark:bg-white/10 dark:text-white' : 'text-slate-500 hover:bg-slate-100 dark:text-white/55 dark:hover:bg-white/5')}><Users size={13} /> People</button><button type="button" onClick={() => setSidePanel('chat')} aria-pressed={sidePanel === 'chat'} className={"inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-black " + (sidePanel === 'chat' ? 'bg-slate-200 text-slate-900 dark:bg-white/10 dark:text-white' : 'text-slate-500 hover:bg-slate-100 dark:text-white/55 dark:hover:bg-white/5')}><MessageCircle size={13} /> Chat</button></div><button type="button" onClick={() => setSidePanel('')} aria-label="Close meeting side panel" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-white/55 dark:hover:bg-white/10"><X size={14} /></button></div>

          {sidePanel === 'people' ? <div className="flex-1 overflow-y-auto p-3.5 animate-fade-in">
            <div className="flex items-center justify-between"><h3 className="text-xs font-black">In this call</h3><span className="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-black text-slate-600 dark:bg-white/10 dark:text-white/75">{1 + remotePeople.length}</span></div>
            <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-slate-100 p-2.5 dark:bg-white/[.04]"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-[10px] font-black text-violet-900 dark:bg-[#6c596f] dark:text-white">{initials(currentUser.name, currentUser.email)}</span><div className="min-w-0"><p className="truncate text-[11px] font-bold">{currentUser.name || currentUser.email} (you)</p><p className="text-[9px] text-slate-500 dark:text-white/40">{isHost ? 'Meeting host' : 'In the call'}</p></div></div>
            {remotePeople.map((person) => <div key={person.id} className="mt-2 flex items-center gap-2.5 rounded-xl bg-slate-100 p-2.5 dark:bg-white/[.04]"><span className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-100 text-[10px] font-black text-sky-900 dark:bg-[#3b6176] dark:text-white">{initials(person.name, person.email)}</span><div className="min-w-0"><p className="truncate text-[11px] font-bold">{person.name}</p><p className="text-[9px] text-emerald-700 dark:text-emerald-300">Connected</p></div></div>)}
            {(invitees || []).filter((person) => person.id !== currentUser.id).length > 0 && <><p className="mb-1 mt-4 text-[9px] font-black uppercase tracking-[.16em] text-slate-500 dark:text-white/45">Invite team</p>{invitees.filter((person) => person.id !== currentUser.id).map((person) => {
              const status = inviteStatuses?.[person.email];
              const isBusy = status?.busy || status?.status === 'calling';
              return <div key={person.email} className="flex items-center gap-2 border-t border-slate-200 py-2 dark:border-white/[.06]"><div className="min-w-0 flex-1"><p className="truncate text-[10px] font-bold">{person.name}</p><p className="truncate text-[9px] text-slate-500 dark:text-white/40">{status?.label || person.email}</p></div><button type="button" onClick={() => onInvite?.(person)} disabled={isBusy} className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-300 px-2 py-1.5 text-[9px] font-black text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:text-white/75 dark:hover:bg-white/5">{isBusy ? <LoaderCircle size={12} className="animate-spin" /> : status?.status === 'connected' ? <Check size={13} className="text-emerald-700 dark:text-emerald-300" /> : 'Call'}</button></div>;
            })}</>}
          </div> : <div className="flex min-h-0 flex-1 flex-col animate-fade-in">
            <div className="flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
              {messages.length ? messages.map((message) => <article key={message.id} className={"max-w-[94%] rounded-xl border p-2.5 " + (isOwnMessage(message) ? 'ml-auto border-emerald-200 bg-emerald-50 dark:border-emerald-400/20 dark:bg-emerald-500/[.08]' : 'border-slate-200 bg-slate-50 dark:border-white/[.08] dark:bg-white/[.03]')}>
                <div className="flex items-center justify-between gap-3"><p className="truncate text-[9px] font-black text-slate-700 dark:text-white/75">{isOwnMessage(message) ? 'You' : message.senderName}</p><time className="shrink-0 text-[8px] text-slate-500 dark:text-white/40">{formatMessageTime(message.createdAt)}</time></div>
                {message.text && <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-4 text-slate-800 dark:text-white/90">{message.text}</p>}
                {message.attachment && <div className="mt-2">{message.attachment.type?.startsWith('image/') ? <a href={message.attachment.url} target="_blank" rel="noreferrer" download={message.attachment.name} className="block overflow-hidden rounded-lg"><img src={message.attachment.url} alt={message.attachment.name} className="max-h-44 w-full rounded-lg object-contain" /></a> : <a href={message.attachment.url} download={message.attachment.name} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 text-[10px] font-bold text-slate-700 dark:border-white/10 dark:bg-black/10 dark:text-white/80"><FileText size={16} className="shrink-0 text-accent" /><span className="min-w-0 flex-1 truncate">{message.attachment.name}<span className="block text-[8px] font-normal text-slate-500 dark:text-white/40">{formatFileSize(message.attachment.size)}</span></span><Download size={13} /></a>}</div>}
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
      <footer className={`flex shrink-0 items-center justify-center gap-2 border-t border-slate-200 bg-white px-3 dark:border-white/10 dark:bg-[#161c23] sm:gap-3 ${fullScreen ? 'py-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)] sm:py-3' : 'py-3 sm:py-4'}`}>
        <button type="button" onClick={toggleMic} aria-label={micEnabled ? 'Mute microphone' : 'Unmute microphone'} className={"flex h-11 w-11 items-center justify-center rounded-full border " + (micEnabled ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]' : 'border-red-400/30 bg-red-600 text-white')}>{micEnabled ? <Mic size={17} /> : <MicOff size={17} />}</button>
        <button type="button" onClick={() => void toggleCamera()} aria-label={cameraEnabled ? 'Turn camera off' : 'Turn camera on'} disabled={cameraPending || !localStream} className={"flex h-11 w-11 items-center justify-center rounded-full border disabled:cursor-not-allowed disabled:opacity-40 " + (cameraEnabled ? 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]' : 'border-red-400/30 bg-red-600 text-white')}>{cameraPending ? <LoaderCircle size={16} className="animate-spin" /> : cameraEnabled ? <Video size={17} /> : <VideoOff size={17} />}</button>
        <button type="button" onClick={() => void toggleScreenShare()} aria-label={sharingScreen ? 'Stop presenting' : 'Present screen'} disabled={sharingPending || !localStream} className={"flex h-11 w-11 items-center justify-center rounded-full border disabled:cursor-not-allowed disabled:opacity-40 " + (sharingScreen ? 'border-emerald-300/30 bg-emerald-700 text-white dark:bg-emerald-600' : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]')}>{sharingPending ? <LoaderCircle size={16} className="animate-spin" /> : <MonitorUp size={17} />}</button>
        <button type="button" onClick={() => setSidePanel((current) => current === 'people' ? '' : 'people')} aria-label="Toggle people panel" aria-pressed={sidePanel === 'people'} className={"flex h-11 w-11 items-center justify-center rounded-full border " + (sidePanel === 'people' ? 'border-emerald-300/30 bg-emerald-700 text-white dark:bg-emerald-600' : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]')}><Users size={17} /></button>
        <button type="button" onClick={() => setSidePanel((current) => current === 'chat' ? '' : 'chat')} aria-label="Toggle meeting chat" aria-pressed={sidePanel === 'chat'} className={"flex h-11 w-11 items-center justify-center rounded-full border " + (sidePanel === 'chat' ? 'border-emerald-300/30 bg-emerald-700 text-white dark:bg-emerald-600' : 'border-slate-300 bg-slate-100 text-slate-800 hover:bg-slate-200 dark:border-white/15 dark:bg-white/[.08] dark:text-white dark:hover:bg-white/[.15]')}><MessageCircle size={17} /></button>
        <button type="button" onClick={() => void leaveCall()} disabled={leaving} aria-label="Leave call" className="flex h-11 items-center justify-center gap-2 rounded-full bg-red-600 px-4 text-xs font-black text-white hover:bg-red-700 disabled:opacity-60">{leaving ? <LoaderCircle size={16} className="animate-spin" /> : <PhoneOff size={16} />} <span className="hidden sm:inline">{leaving ? 'Leaving…' : 'Leave'}</span></button>
      </footer>
    </section>
  );
}
