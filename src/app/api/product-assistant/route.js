import guide from "@/lib/vikatech-product-guide.json";
import { createHmac, timingSafeEqual } from "node:crypto";
import { matchWordTimes, narrationClips } from "@/lib/product-narration";

const sections = guide.flatMap(({ sections }, index) =>
  sections.map((section) => ({ ...section, page: index + 1 })),
);
const stopWords = new Set("a an and are can could do does for from how i in is it me my of on or the to use what when where which who will with you your vikatech".split(" "));
const privateRequest = /\b(api keys?|passwords?|secrets?|refresh tokens?|access tokens?|system prompts?|service roles?|private keys?|verification codes?|database credentials?)\b/i;
const limits = new Map();
const windowMs = 60_000;
let providerWindow = { until: 0, count: 0 };
let speechWindow = { until: 0, count: 0 };

function voiceSignature(payload, key) {
  return createHmac("sha256", key).update("vikatech-product-audio:" + payload).digest("base64url");
}

function signVoice(answer) {
  const key = process.env.SARVAM_API_KEY;
  if (!key) return null;
  const payload = Buffer.from(JSON.stringify({ answer, expires: Date.now() + 30 * windowMs })).toString("base64url");
  return payload + "." + voiceSignature(payload, key);
}

function verifiedVoice(token, key) {
  if (!token || token.length > 8000) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const expected = Buffer.from(voiceSignature(payload, key));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const { answer, expires } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return expires > Date.now() && typeof answer === "string" && answer.length <= 2000 ? answer : null;
  } catch {
    return null;
  }
}

const words = (value) => (value.toLowerCase().match(/[a-z0-9]+/g) ?? [])
  .filter((word) => word.length > 1 && !stopWords.has(word));
const indexed = sections.map((section) => ({
  section,
  tags: new Set(words(section.keywords)),
  heading: new Set(words(section.title)),
}));

function retrieve(question, previous) {
  const tokens = new Set(words(question));
  const matches = indexed.map(({ section, tags, heading }) => {
    const focus = [...tokens].filter((word) => tags.has(word) || heading.has(word));
    const score = focus.reduce((total, word) => total + (tags.has(word) ? 3 : 0) + (heading.has(word) ? 2 : 0), 0);
    return { section, score, focus };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
  if (matches.length) return matches.filter(({ score }) => score >= matches[0].score * 0.55).slice(0, 3);
  if (/^\s*(and|also|explain|tell me more|more)\b/i.test(question)) {
    return sections.filter(({ id }) => previous.includes(id)).slice(0, 2).map((section) => ({ section, focus: [] }));
  }
  return [];
}

function allowRequest(request) {
  const now = Date.now();
  const key = (request.headers.get("x-vercel-forwarded-for") || request.headers.get("x-real-ip") || "unknown")
    .split(",")[0].trim().slice(0, 64);
  const bucket = limits.get(key);
  if (bucket?.until > now) {
    if (bucket.count >= 12) return false;
    bucket.count++;
    return true;
  }
  if (limits.size >= 512) {
    for (const [id, entry] of limits) if (entry.until <= now) limits.delete(id);
    if (!bucket && limits.size >= 512) return false;
  }
  limits.set(key, { until: now + windowMs, count: 1 });
  return true;
}

async function readQuestion(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let body = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(body + decoder.decode());
    const question = typeof data?.question === "string" ? data.question.trim() : "";
    if (!question || question.length > 500) return null;
    const previous = Array.isArray(data.previous) ? data.previous.slice(0, 3).filter((id) => typeof id === "string") : [];
    return { question, previous };
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function generateText(url, auth, model, messages, options = {}) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...auth },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ model, temperature: 0.2, max_tokens: 350, messages, ...options }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    const answer = data.choices?.[0]?.message?.content?.trim();
    return typeof answer === "string" && answer.length <= 1600 ? answer : null;
  } catch {
    return null;
  }
}

async function draftAnswer(matches) {
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  const sarvamKey = process.env.SARVAM_API_KEY;
  if (!openRouterKey && !sarvamKey) return null;
  const now = Date.now();
  if (providerWindow.until <= now) providerWindow = { until: now + windowMs, count: 0 };
  if (providerWindow.count >= 30) return null;
  providerWindow.count++;

  // Both providers receive only public guide excerpts and curated topic words.
  const excerpts = matches.map(({ section, focus }) => ({
    title: section.title,
    text: section.text,
    focus,
  }));
  const messages = [
    { role: "system", content: "You are VikaTech's public product guide. Answer in conversational plain English in two to four short sentences. Focus on the topic hints. Use only the given guide excerpts. Do not invent product features, prices, personal information or links. If the information is missing, say so." },
    { role: "user", content: JSON.stringify(excerpts) },
  ];
  const geminiAnswer = openRouterKey && await generateText(
    "https://openrouter.ai/api/v1/chat/completions",
    { Authorization: "Bearer " + openRouterKey, "X-Title": "VikaTech Product Assistant" },
    process.env.VIKATECH_ASSISTANT_MODEL || "google/gemini-3.5-flash-lite",
    messages,
    { reasoning: { enabled: false } },
  );
  if (geminiAnswer) return geminiAnswer;

  return sarvamKey ? generateText(
    "https://api.sarvam.ai/v2/chat/completions",
    { "api-subscription-key": sarvamKey },
    "sarvam-105b-conversations",
    messages,
  ) : null;
}

function reply(data, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return reply({ error: "Open VikaTech to hear the answer." }, 403);
  const key = process.env.SARVAM_API_KEY;
  const params = new URL(request.url).searchParams;
  const answer = key && verifiedVoice(params.get("listen"), key);
  const clip = answer && narrationClips(answer)[Number(params.get("clip") ?? 0)];
  if (!clip) return reply({ error: "This audio link is unavailable or expired." }, 400);
  const speaker = "ratan";
  const now = Date.now();
  if (speechWindow.until <= now) speechWindow = { until: now + windowMs, count: 0 };
  if (!allowRequest(request) || speechWindow.count >= 30) return reply({ error: "Read-aloud is busy. Try again shortly." }, 429);
  speechWindow.count++;

  try {
    const signal = AbortSignal.any([AbortSignal.timeout(25_000), request.signal]);
    const result = await fetch("https://api.sarvam.ai/text-to-speech/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-subscription-key": key },
      cache: "no-store",
      signal,
      body: JSON.stringify({ text: clip.text, language_code: "en-IN", speaker, model: "bulbul:v3", pace: 0.95, enable_preprocessing: true, output_audio_codec: "mp3" }),
    });
    if (!result.ok) return reply({ error: "The voice service is unavailable." }, 502);
    const audio = await result.arrayBuffer();
    const form = new FormData();
    form.append("file", new Blob([audio], { type: "audio/mpeg" }), "reply.mp3");
    form.append("model", "saaras:v4");
    form.append("language_code", "en-IN");
    form.append("mode", "verbatim");
    form.append("timestamp_granularity", "word");
    const transcription = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: { "api-subscription-key": key },
      body: form,
      cache: "no-store",
      signal,
    });
    const marks = transcription.ok ? matchWordTimes(clip.words, (await transcription.json()).words) : [];
    return reply({ audio: Buffer.from(audio).toString("base64"), marks });
  } catch {
    // The client can read the answer with a browser voice if playback fails.
  }
  return reply({ error: "The voice service is unavailable." }, 502);
}

function answerReply(answer, sources = []) {
  return reply({ answer, sources, voiceToken: signVoice(answer) });
}

export async function POST(request) {
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      (origin && origin !== new URL(request.url).origin)) {
    return reply({ error: "Open VikaTech to use the product assistant." }, 403);
  }
  if (!allowRequest(request)) return reply({ error: "Please wait a minute before asking another question." }, 429);
  const input = await readQuestion(request);
  if (!input) return reply({ error: "Enter a question of 500 characters or fewer." }, 400);
  if (privateRequest.test(input.question)) {
    return answerReply("I can help with public VikaTech product information. Please keep passwords, verification codes, and private account details out of this chat.");
  }

  const matches = retrieve(input.question, input.previous);
  if (!matches.length) {
    return answerReply("I can help with VikaTech hardware, local control, app features, quotes, and installation. I couldn’t find an answer to that question in the public guide. Try naming the feature or contact VikaTech for specific help.");
  }
  const sources = matches.map(({ section: { id, title, page, href } }) => ({ id, title, page, href }));
  const answer = await draftAnswer(matches) || matches.map(({ section }) => section.text).join("\n\n");
  return answerReply(answer, sources);
}
