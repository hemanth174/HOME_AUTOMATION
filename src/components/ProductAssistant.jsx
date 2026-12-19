"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, BookOpen, Check, Copy, Mic, MicOff, Sparkles, ThumbsDown, ThumbsUp, Volume2, VolumeX, X } from "lucide-react";
import { completeWordTimes, narrationClips } from "@/lib/product-narration";

const guideUrl = "/vikatech-product-guide.pdf";
const suggestions = [
  "Does VikaTech work without internet?",
  "What hardware can I order?",
  "Can I link Google Home?",
];
const iconButton = "grid size-11 shrink-0 place-items-center rounded-xl text-[#315e9c] transition-colors hover:bg-[#eaf0f8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e9c] aria-pressed:bg-[#eaf0f8] disabled:opacity-50";

function AnswerActions({ answer, onStatus, reading, onRead }) {
  const [copied, setCopied] = useState(false);
  const [vote, setVote] = useState(null);

  async function copyAnswer() {
    try {
      await navigator.clipboard.writeText(answer);
      setCopied(true);
      onStatus("Answer copied.");
    } catch {
      onStatus("Couldn’t copy automatically. You can select and copy the answer text.");
    }
  }

  function feedback(value) {
    const next = vote === value ? null : value;
    setVote(next);
    onStatus(next ? "Feedback saved in this chat." : "Feedback removed.");
  }

  return (
    <div className="mt-1 flex flex-wrap">
      <button type="button" aria-label={reading ? "Stop reading" : "Read answer aloud"} title={reading ? "Stop reading" : "Read answer aloud"} aria-pressed={reading} className={iconButton} onClick={onRead}>{reading ? <VolumeX size={17} /> : <Volume2 size={17} />}</button>
      <button type="button" aria-label="Copy answer" title="Copy answer" className={iconButton} onClick={copyAnswer}>{copied ? <Check size={17} /> : <Copy size={17} />}</button>
      <button type="button" aria-label="Helpful answer" title="Helpful" aria-pressed={vote === "helpful"} className={iconButton} onClick={() => feedback("helpful")}><ThumbsUp size={17} /></button>
      <button type="button" aria-label="Unhelpful answer" title="Unhelpful" aria-pressed={vote === "unhelpful"} className={iconButton} onClick={() => feedback("unhelpful")}><ThumbsDown size={17} /></button>
    </div>
  );
}

export default function ProductAssistant() {
  const dialog = useRef(null);
  const launcher = useRef(null);
  const conversation = useRef(null);
  const bottom = useRef(null);
  const request = useRef(null);
  const recognition = useRef(null);
  const speech = useRef(null);
  const audio = useRef(null);
  const messageId = useRef(0);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [reading, setReading] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  useEffect(() => {
    if (highlight === null) return;
    const log = conversation.current;
    const word = log?.querySelector("[data-spoken-word]");
    if (!word) return;
    const visible = log.getBoundingClientRect();
    const bounds = word.getBoundingClientRect();
    if (bounds.top < visible.top) log.scrollTop += bounds.top - visible.top - 16;
    else if (bounds.bottom > visible.bottom) log.scrollTop += bounds.bottom - visible.bottom + 16;
  }, [highlight]);

  useEffect(() => () => {
    request.current?.abort();
    recognition.current?.abort();
    if (speech.current) window.speechSynthesis?.cancel();
    audio.current?.controller.abort();
    if (audio.current?.context.state !== "closed") void audio.current?.context.close().catch(() => {});
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) dialog.current?.close();
    };
    const handleOutside = (event) => {
      if (!dialog.current?.contains(event.target) && !launcher.current?.contains(event.target)) dialog.current?.close();
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("pointerdown", handleOutside);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("pointerdown", handleOutside);
    };
  }, [open]);

  function releaseAudio() {
    const player = audio.current;
    audio.current = null;
    if (!player) return;
    player.controller.abort();
    if (player.context.state !== "closed") void player.context.close().catch(() => {});
  }

  function stopAudio() {
    recognition.current?.abort();
    recognition.current = null;
    if (speech.current) {
      speech.current = null;
      window.speechSynthesis?.cancel();
    }
    releaseAudio();
    setListening(false);
    setReading(null);
    setHighlight(null);
  }

  async function ask(text) {
    const value = text.trim();
    if (!value || request.current || value.length > 500) return;
    stopAudio();
    const controller = new AbortController();
    request.current = controller;
    const previous = messages.findLast(({ sources }) => sources?.length)?.sources.map(({ id }) => id) ?? [];
    setQuestion("");
    setStatus("");
    setBusy(true);
    const userId = ++messageId.current;
    setMessages((current) => [...current.slice(-18), { id: userId, question: value }]);
    try {
      const response = await fetch("/api/product-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ question: value, previous }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The assistant is temporarily unavailable.");
      const answerId = ++messageId.current;
      setMessages((current) => [...current, { id: answerId, answer: result.answer, sources: result.sources, voiceToken: result.voiceToken }]);
    } catch (error) {
      if (controller.signal.aborted) return;
      setQuestion(value);
      setMessages((current) => current.slice(0, -1));
      setStatus(error.message === "Failed to fetch" ? "Couldn’t connect. You can try again." : error.message);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function toggleMicrophone() {
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStatus("Voice input isn’t available in this browser. You can type your question.");
      return;
    }
    stopAudio();
    const listener = new SpeechRecognition();
    listener.lang = navigator.language || "en-IN";
    listener.interimResults = false;
    listener.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript;
      if (transcript) {
        setQuestion((current) => [current.trim(), transcript.trim()].filter(Boolean).join(" ").slice(0, 500));
        setStatus("Transcript ready. Edit it or send your question.");
      }
    };
    listener.onerror = ({ error }) => {
      if (error !== "aborted") setStatus("Couldn’t transcribe speech. Check microphone permissions or type your question.");
    };
    listener.onend = () => {
      if (recognition.current === listener) {
        recognition.current = null;
        setListening(false);
      }
    };
    recognition.current = listener;
    try {
      listener.start();
      setListening(true);
      setStatus("Listening…");
    } catch {
      recognition.current = null;
      setStatus("Couldn’t start the microphone. You can type your question.");
    }
  }

  function speakInBrowser(message, startAt = 0) {
    const engine = window.speechSynthesis;
    if (!engine || !window.SpeechSynthesisUtterance) {
      setReading(null);
      setStatus("Read-aloud isn’t available right now.");
      return;
    }
    const voices = engine.getVoices().filter(({ lang }) => /^en(?:-|$)/i.test(lang));
    const voice = voices.find(({ name }) => /ratan|david|mark|guy|daniel|alex|male\b/i.test(name) && !/female/i.test(name))
      ?? voices.find(({ lang, localService }) => /^en-in$/i.test(lang) && localService)
      ?? voices.find(({ localService }) => localService) ?? voices[0];
    const clips = narrationClips(message.answer).slice(startAt);
    const playback = { utterance: null };
    speech.current = playback;
    setReading(message.id);
    setStatus("");
    function next() {
      if (speech.current !== playback) return;
      const clip = clips.shift();
      if (!clip) {
        speech.current = null;
        setReading(null);
        setHighlight(null);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(clip.text);
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || "en-US";
      utterance.rate = 0.95;
      utterance.onboundary = ({ name, charIndex }) => {
        if (speech.current !== playback || name === "sentence") return;
        const index = clip.words[0].index + charIndex;
        const word = clip.words.findLast((part) => part.index <= index);
        setHighlight(word?.index ?? null);
      };
      utterance.onend = next;
      utterance.onerror = () => {
        if (speech.current !== playback) return;
        speech.current = null;
        setReading(null);
        setHighlight(null);
        setStatus("This browser couldn’t play the answer. You can copy it instead.");
      };
      playback.utterance = utterance;
      engine.speak(utterance);
    }
    next();
  }

  async function readAnswer(message) {
    stopAudio();
    setStatus("");
    if (reading === message.id) return;
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!message.voiceToken || !Context) {
      speakInBrowser(message);
      return;
    }
    let clipIndex = 0;
    let playback;
    try {
      const context = new Context();
      const controller = new AbortController();
      playback = { context, controller };
      audio.current = playback;
      setReading(message.id);
      setStatus("Preparing audio…");
      const resume = context.resume();
      const clips = narrationClips(message.answer);

      async function fetchClip(index) {
        try {
          const query = new URLSearchParams({ listen: message.voiceToken, clip: String(index) });
          const response = await fetch("/api/product-assistant?" + query, { signal: controller.signal });
          if (!response.ok) return null;
          const result = await response.json();
          const bytes = Uint8Array.from(atob(result.audio), (character) => character.charCodeAt(0));
          const buffer = await context.decodeAudioData(bytes.buffer);
          return { buffer, marks: completeWordTimes(clips[index].words, result.marks, buffer.duration) };
        } catch {
          return null;
        }
      }

      let pending = fetchClip(0);
      await resume;
      for (; clipIndex < clips.length; clipIndex++) {
        const clip = await pending;
        if (controller.signal.aborted) return;
        if (!clip) throw new Error("Voice clip unavailable");
        if (clipIndex + 1 < clips.length) pending = fetchClip(clipIndex + 1);
        setStatus("");
        await new Promise((resolve) => {
          const source = context.createBufferSource();
          source.buffer = clip.buffer;
          source.connect(context.destination);
          let frame;
          let last = null;
          const started = context.currentTime;
          const update = () => {
            const time = context.currentTime - started;
            const current = clip.marks.find(({ start, end }) => time >= start && time < end)?.index ?? null;
            if (current !== last) {
              last = current;
              setHighlight(current);
            }
            frame = requestAnimationFrame(update);
          };
          const finish = () => {
            cancelAnimationFrame(frame);
            controller.signal.removeEventListener("abort", finish);
            source.onended = null;
            source.disconnect();
            resolve();
          };
          source.onended = finish;
          controller.signal.addEventListener("abort", finish, { once: true });
          source.start(started);
          update();
        });
        if (controller.signal.aborted) return;
        setHighlight(null);
      }
      releaseAudio();
      setReading(null);
    } catch {
      if (playback && audio.current !== playback) return;
      releaseAudio();
      setHighlight(null);
      speakInBrowser(message, clipIndex);
    }
  }

  return (
    <div className="fixed right-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[95] sm:right-6 sm:bottom-6">
      <button ref={launcher} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls="vikatech-assistant" onClick={() => {
        if (dialog.current.open) dialog.current.close();
        else { dialog.current.show(); setOpen(true); }
      }} className="inline-flex min-h-12 w-40 items-center justify-center gap-2 rounded-full border border-white/30 bg-[#18283d] px-3 text-sm font-bold text-[#fff] shadow-lg transition-colors hover:bg-[#315e9c] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-[#315e9c]">
        <Sparkles size={18} aria-hidden="true" /> Ask VikaTech
      </button>
      <dialog ref={dialog} id="vikatech-assistant" aria-labelledby="vikatech-assistant-title" onClose={() => { setOpen(false); stopAudio(); setStatus(""); }} className="absolute inset-auto right-0 bottom-[calc(100%+0.875rem)] m-0 h-[min(37rem,calc(100dvh-6rem-env(safe-area-inset-bottom)))] max-h-none w-[min(28rem,calc(100vw-1.5rem))] max-w-none overflow-visible rounded-3xl border border-[#d5dde5] bg-white p-0 font-[family-name:var(--font-sora)] text-[#18283d] shadow-2xl after:pointer-events-none after:absolute after:top-full after:right-20 after:h-3 after:w-6 after:translate-x-1/2 after:bg-white after:[clip-path:polygon(0_0,100%_0,50%_100%)] sm:w-[min(28rem,calc(100vw-3rem))]">
        <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[inherit]">
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#dce4ee] bg-[#edf2f8] px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[#18283d] text-[#fff]"><Sparkles size={19} aria-hidden="true" /></span>
              <div className="min-w-0">
                <h2 id="vikatech-assistant-title" className="text-base font-extrabold">VikaTech assistant</h2>
                <a href={guideUrl} target="_blank" rel="noopener" className="inline-flex min-h-7 items-center gap-1.5 text-xs font-semibold text-[#315e9c] hover:underline"><BookOpen size={13} aria-hidden="true" /> Product guide PDF</a>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" className={iconButton} aria-label="Close assistant" onClick={() => dialog.current.close()}><X size={20} /></button>
            </div>
          </header>
          <div ref={conversation} role="log" aria-label="Conversation" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
            <p className="rounded-2xl rounded-tl-sm bg-[#f3f6fa] p-3">Hi! Ask me about VikaTech devices, installation, the app, or how to get a quote.</p>
            {!messages.length && (
              <div className="flex flex-wrap gap-2">
                {suggestions.map((item) => <button key={item} type="button" onClick={() => ask(item)} className="min-h-11 rounded-full border border-[#cbd8e7] px-3 py-1.5 text-left text-xs font-semibold text-[#315e9c] hover:bg-[#edf2f8]">{item}</button>)}
              </div>
            )}
            {messages.map((message) => message.question ? (
              <p key={message.id} className="ml-auto w-fit max-w-[92%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-[#18283d] px-3.5 py-2.5 text-[#fff]">{message.question}</p>
            ) : (
              <div key={message.id}>
                <div className="rounded-2xl rounded-tl-sm bg-[#f3f6fa] px-3.5 py-3">
                  <p className="whitespace-pre-wrap">{reading === message.id && highlight !== null
                    ? [...message.answer.matchAll(/\s+|\S+/gu)].map((part) => part.index === highlight
                      ? <mark key={part.index} data-spoken-word className="rounded-sm bg-[#ffdf81] text-[#18283d]">{part[0]}</mark>
                      : part[0])
                    : message.answer}</p>
                  {!!message.sources.length && (
                    <ul aria-label="Product guide sources" className="mt-2 space-y-1 border-t border-[#dce4ee] pt-2">
                      {message.sources.map(({ id, title, page }) => (
                        <li key={id}><a href={guideUrl + "#page=" + page} target="_blank" rel="noopener" className="text-xs font-semibold text-[#315e9c] underline underline-offset-2">{title} · Guide page {page}</a></li>
                      ))}
                    </ul>
                  )}
                </div>
                <AnswerActions answer={message.answer} onStatus={setStatus} reading={reading === message.id} onRead={() => readAnswer(message)} />
              </div>
            ))}
            {busy && <p className="text-sm text-[#526070]">Checking the product guide…</p>}
            <div ref={bottom} />
          </div>
          <form onSubmit={(event) => { event.preventDefault(); ask(question); }} className="shrink-0 border-t border-[#dce4ee] px-3 py-3">
            <p role="status" className="mb-1 min-h-4 px-1 text-xs text-[#526070]">{status}</p>
            <div className="flex min-w-0 items-end gap-1 rounded-2xl border border-[#cbd8e7] bg-white p-1.5 focus-within:border-[#315e9c]">
              <button type="button" aria-pressed={listening} aria-label={listening ? "Stop microphone" : "Speak a question"} title={listening ? "Stop microphone" : "Speak a question"} className={iconButton} onClick={toggleMicrophone} disabled={busy}>{listening ? <MicOff size={19} /> : <Mic size={19} />}</button>
              <textarea aria-label="Your question" rows={1} maxLength={500} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); ask(question); } }} placeholder="Ask about VikaTech" className="min-h-11 min-w-0 flex-1 resize-none bg-white px-1 py-3 text-base text-[#18283d] outline-none placeholder:text-[#526070]" />
              <button type="submit" aria-label="Send question" className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#18283d] text-[#fff] hover:bg-[#315e9c] disabled:opacity-45" disabled={busy || !question.trim()}><ArrowUp size={20} /></button>
            </div>
            <p className="mt-2 px-1 text-[11px] leading-snug text-[#526070]">Keep personal details out of chat. Voice input uses your browser’s speech service.</p>
          </form>
        </div>
      </dialog>
    </div>
  );
}
