"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Bug, Check, Heart, Lightbulb, MessageSquareText, ShieldCheck, Star } from "lucide-react";
import { supabase } from "@/lib/supabase";

const ratings = [
  { value: 1, label: "Poor" },
  { value: 2, label: "Fair" },
  { value: 3, label: "Good" },
  { value: 4, label: "Very good" },
  { value: 5, label: "Great" },
];

const topics = [
  { value: "idea", label: "An idea", detail: "Suggest an improvement", Icon: Lightbulb },
  { value: "issue", label: "An issue", detail: "Tell us what went wrong", Icon: Bug },
  { value: "praise", label: "A win", detail: "Share what works well", Icon: Heart },
  { value: "other", label: "Something else", detail: "Anything on your mind", Icon: MessageSquareText },
];

const topicPrompts = {
  idea: "What would make VikaTech more useful in your home?",
  issue: "What happened, and what did you expect instead?",
  praise: "What’s working especially well for you?",
  other: "What would you like the VikaTech team to know?",
};

export default function FeedbackForm() {
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [kind, setKind] = useState("idea");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const messagePrompt = rating > 0 && rating <= 2
    ? "What felt harder than it should?"
    : topicPrompts[kind];

  async function submitFeedback(event) {
    event.preventDefault();
    if (sending) return;
    if (!rating) {
      setError("Choose a rating before sending.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error("Your session expired. Sign in again and retry.");
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        cache: "no-store",
        body: JSON.stringify({ rating, kind, message: message.trim(), pagePath: window.location.pathname }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "We couldn’t send your feedback. Try again.");
      setSent(true);
    } catch (failure) {
      setError(failure.message || "We couldn’t send your feedback. Try again.");
    } finally {
      setSending(false);
    }
  }

  function sendAnother() {
    setRating(0);
    setHoverRating(0);
    setKind("idea");
    setMessage("");
    setSent(false);
    setError("");
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl overflow-hidden rounded-[1.75rem] border border-border bg-card font-[family-name:var(--font-sora)] shadow-[0_24px_72px_rgba(0,0,0,.18)] lg:grid-cols-[.88fr_1.12fr]">
      <section className="flex flex-col justify-between gap-8 bg-accent p-6 text-[var(--btn-text)] sm:p-8 lg:min-h-[620px] lg:p-10">
        <Link href="/support" className="inline-flex min-h-10 w-fit items-center gap-2 text-xs font-bold opacity-75 transition-opacity hover:opacity-100 focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current">
          <ArrowLeft size={15} aria-hidden="true" /> Back to support
        </Link>
        <div className="max-w-lg">
          <h1 className="text-[var(--btn-text)] [[data-theme=light]_&]:!text-[var(--btn-text)] text-3xl font-black leading-[1.08] tracking-[-0.03em] sm:text-4xl lg:text-[2.85rem]">Your home is the best place to start.</h1>
          <p className="mt-4 max-w-md text-sm leading-7 opacity-75 sm:text-base">Tell us how VikaTech is working for you, what needs a little more thought, or what you’d love to see next.</p>
        </div>
        <div className="flex max-w-md items-start gap-3 border-t border-current/20 pt-5">
          <ShieldCheck size={19} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p className="text-xs leading-5 opacity-80">Your note and account email go to the VikaTech admin team. Leave out passwords and private access codes.</p>
        </div>
      </section>

      <section aria-labelledby="feedback-form-title" className="min-w-0 p-5 sm:p-7 lg:p-8">
        {sent ? (
          <div role="status" className="flex min-h-[34rem] flex-col justify-center py-8">
            <span className="grid size-14 place-items-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"><Check size={26} aria-hidden="true" /></span>
            <h2 id="feedback-form-title" className="mt-6 text-2xl font-black tracking-tight text-text">Thanks for sharing that.</h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-text-muted">Your feedback is in the VikaTech admin review queue and will help guide future improvements.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button type="button" onClick={sendAnother} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 text-xs font-black text-[var(--btn-text)] transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-accent">Send another note</button>
              <Link href="/support" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-xs font-bold text-text transition-colors hover:bg-card-alt focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-accent">Back to support <ArrowRight size={14} aria-hidden="true" /></Link>
            </div>
          </div>
        ) : (
          <form onSubmit={submitFeedback} aria-busy={sending} className="space-y-5">
            <header className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div>
                <h2 id="feedback-form-title" className="text-xl font-black tracking-tight text-text sm:text-2xl">Share your feedback</h2>
                <p className="mt-1.5 text-xs leading-5 text-text-muted">A rating and a short note are all we need.</p>
              </div>
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent-bg text-accent"><MessageSquareText size={19} aria-hidden="true" /></span>
            </header>

            <fieldset>
              <legend className="text-sm font-black text-text">How has your experience been? <span className="text-[10px] font-bold text-text-muted">Required</span></legend>
              <div className="mt-2 flex w-fit items-center gap-1 sm:gap-2" onMouseLeave={() => setHoverRating(0)}>
                {ratings.map(({ value, label }) => (
                  <label key={value} onMouseEnter={() => setHoverRating(value)} className="block cursor-pointer rounded-xl">
                    <input type="radio" name="experience-rating" value={value} checked={rating === value} aria-label={`${value} out of 5 stars, ${label}`} onFocus={() => setHoverRating(value)} onBlur={() => setHoverRating(0)} onChange={() => { setRating(value); setError(""); }} required className="peer sr-only" />
                    <span className="grid size-11 place-items-center rounded-xl text-text-muted transition-colors hover:bg-accent-bg peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent sm:size-12">
                      <Star size={28} strokeWidth={1.8} className={(value <= (hoverRating || rating) ? "fill-[#f3c969] text-[#9a6d13]" : "text-text-muted/60") + " transition-colors"} aria-hidden="true" />
                    </span>
                  </label>
                ))}
              </div>
              <p className="mt-1 min-h-5 text-xs font-semibold text-text-muted" aria-live="polite">{rating ? `${ratings[rating - 1].label} · ${rating} out of 5` : "Choose a star rating"}</p>
            </fieldset>

            <fieldset>
              <legend className="text-sm font-black text-text">What would you like to share?</legend>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:gap-3">
                {topics.map(({ value, label, detail, Icon }) => (
                  <button key={value} type="button" aria-pressed={kind === value} onClick={() => { setKind(value); setError(""); }} className={`group flex min-h-[4.75rem] min-w-0 items-start gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${kind === value ? "border-accent/60 bg-accent-bg" : "border-border bg-card hover:border-accent/40 hover:bg-card-alt/60"}`}>
                    <span className={`grid size-9 shrink-0 place-items-center rounded-xl transition-colors ${kind === value ? "bg-accent text-[var(--btn-text)]" : "bg-card-alt text-text-muted group-hover:text-text"}`}><Icon size={17} aria-hidden="true" /></span>
                    <span className="min-w-0 pt-0.5">
                      <span className="block text-xs font-black leading-5 text-text">{label}</span>
                      <span className="mt-0.5 block text-[10px] leading-4 text-text-muted">{detail}</span>
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div>
              <div className="flex flex-wrap items-end justify-between gap-2">
                <label htmlFor="product-feedback" className="text-sm font-black text-text">{messagePrompt}</label>
                <span className="text-[11px] tabular-nums text-text-muted">{message.length}/2000</span>
              </div>
              <textarea id="product-feedback" value={message} onChange={(event) => setMessage(event.target.value)} minLength={10} maxLength={2000} required rows={4} placeholder="A specific moment or detail helps us understand…" className="mt-2 min-h-28 w-full resize-y rounded-2xl border border-border bg-input px-4 py-3 text-sm leading-6 text-text outline-none placeholder:text-text-muted focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
            </div>

            {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-semibold leading-5 text-red-600 dark:text-red-300">{error}</p>}
            <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-sm text-[10px] leading-5 text-text-muted">Submissions are visible to VikaTech admins. Please don’t include credentials or private access details.</p>
              <button type="submit" disabled={sending} className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-xs font-black text-[var(--btn-text)] transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60">{sending ? "Sending…" : "Send feedback"} <ArrowRight size={15} aria-hidden="true" /></button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
