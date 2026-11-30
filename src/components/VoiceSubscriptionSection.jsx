"use client";

import { useEffect, useState } from "react";
import { Check, Flame, Mic, Shield, Sparkles, Zap } from "lucide-react";
import { DEFAULT_VOICE_SUBSCRIPTION, getLocalVoiceSubscription, getVoicePlans, mergeVoiceSubscriptionSettings } from "@/lib/voiceSubscription";

const PLAN_ICONS = [Zap, Flame, Sparkles, Shield];
const PLAN_ACCENTS = [
  "border-cyan-500/40 bg-cyan-500/5",
  "border-amber-500/80 bg-amber-500/5 ring-1 ring-amber-500/20",
  "border-violet-500/40 bg-violet-500/5",
  "border-emerald-500/40 bg-emerald-500/5",
];

export default function VoiceSubscriptionSection() {
  const [settings, setSettings] = useState(DEFAULT_VOICE_SUBSCRIPTION);
  const [billing, setBilling] = useState("yearly");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch("/api/voice-subscription");
        const data = await res.json();
        if (active && data.settings) {
          setSettings(mergeVoiceSubscriptionSettings(data.settings));
        }
      } catch {
        if (active) setSettings(getLocalVoiceSubscription());
      } finally {
        if (active) setLoading(false);
      }
    };
    load();

    const handleUpdate = (e) => {
      if (e.detail) setSettings(e.detail);
    };
    window.addEventListener("vk:voice-subscription-change", handleUpdate);
    return () => {
      active = false;
      window.removeEventListener("vk:voice-subscription-change", handleUpdate);
    };
  }, []);

  // If disabled by administrator, do not render on website
  if (!settings.enabled) return null;

  const plans = getVoicePlans(settings);

  return (
    <section
      id="voice-subscription"
      aria-label="Voice Agent Subscription Plans"
      className="relative overflow-hidden py-16 sm:py-24"
    >
      {/* Decorative ambient background glows */}
      <div className="pointer-events-none absolute -top-40 left-1/2 -z-10 h-96 w-96 -translate-x-1/2 rounded-full bg-amber-500/10 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 right-10 -z-10 h-80 w-80 rounded-full bg-cyan-500/10 blur-[100px]" />

      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Section Heading */}
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-amber-500">
            <Mic size={14} className="text-amber-500" />
            <span>Voice Intelligence Plans</span>
          </div>

          <h2 className="mt-4 text-3xl font-black tracking-tight text-text sm:text-4xl lg:text-5xl">
            {settings.headline || "VikaTech Voice Intelligence"}
          </h2>

          <p className="mx-auto mt-3 max-w-2xl text-sm font-medium leading-relaxed text-text-muted sm:text-base">
            {settings.subheadline ||
              "Command and automate your connected home with conversational precision. Choose the billing frequency that works for you."}
          </p>

          {/* Billing Frequency Segmented Control */}
          <div className="mt-8 inline-flex items-center rounded-2xl border border-border bg-card/80 p-1.5 shadow-sm backdrop-blur-md">
            <button
              type="button"
              onClick={() => setBilling("monthly")}
              className={`rounded-xl px-4 py-2 text-xs font-black transition-all sm:px-5 sm:py-2.5 ${
                billing === "monthly"
                  ? "bg-accent text-[var(--btn-text)] shadow-sm"
                  : "text-text-muted hover:text-text"
              }`}
            >
              Monthly Billing
            </button>
            <button
              type="button"
              onClick={() => setBilling("yearly")}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-black transition-all sm:px-5 sm:py-2.5 ${
                billing === "yearly"
                  ? "bg-accent text-[var(--btn-text)] shadow-sm"
                  : "text-text-muted hover:text-text"
              }`}
            >
              <span>Yearly Billing</span>
              {settings.discountBadge && (
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-500">
                  {settings.discountBadge}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Pricing Cards Grid */}
        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4 lg:gap-7">
          {plans.map((plan, index) => {
            const Icon = PLAN_ICONS[index % PLAN_ICONS.length];
            const price = billing === "monthly" ? plan.monthlyPrice : plan.yearlyPrice;
            const period = billing === "monthly" ? plan.monthlyPeriod : plan.yearlyPeriod;
            const features = billing === "monthly" ? plan.monthlyFeatures : plan.yearlyFeatures;
            const highlighted = plan.highlighted || (billing === "yearly" && plan.id === "home");

            return (
              <div
                key={plan.id}
                className={`relative flex min-h-[420px] flex-col justify-between rounded-3xl border bg-card p-6 shadow-sm transition-all sm:p-7 ${
                  highlighted ? PLAN_ACCENTS[index % PLAN_ACCENTS.length] : "border-border hover:border-accent/40"
                }`}
              >
                {!plan.active && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center rounded-3xl bg-background/25 backdrop-blur-[2px]">
                    <span className="rounded-full border border-border bg-card/90 px-4 py-2 text-xs font-black uppercase tracking-wider text-text-muted shadow-lg">
                      Coming Soon
                    </span>
                  </div>
                )}
                {plan.badge && (
                  <div className="absolute -top-3.5 right-5 flex items-center gap-1 rounded-full bg-gradient-to-r from-amber-500 to-orange-500 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-black shadow-md">
                    {plan.id === "home" && <Sparkles size={11} />}
                    <span>{plan.badge}</span>
                  </div>
                )}

                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-accent">
                        <Icon size={18} />
                      </div>
                      <h3 className="text-lg font-black text-text sm:text-xl">{plan.name}</h3>
                      <p className="mt-1 text-xs font-medium leading-relaxed text-text-muted">{plan.description}</p>
                    </div>
                    <span className="rounded-full border border-border bg-background px-2.5 py-1 text-[9px] font-black uppercase text-text-muted">
                      {billing}
                    </span>
                  </div>

                  <div className="mt-6 flex flex-wrap items-baseline gap-1.5">
                    <span className="font-mono text-3xl font-black text-text sm:text-4xl">{price}</span>
                    {period && <span className="text-xs font-bold text-text-muted">{period}</span>}
                  </div>

                  <div className="mt-6 space-y-3 border-t border-border/60 pt-6">
                    <p className="text-[10px] font-black uppercase tracking-wider text-text-muted">What's included</p>
                    {features.map((feature, featureIndex) => (
                      <div key={`${plan.id}-${featureIndex}`} className="flex items-start gap-2.5 text-xs font-semibold text-text">
                        <Check size={16} className="mt-0.5 shrink-0 text-emerald-500" />
                        <span>{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-8 pt-2">
                  {plan.active ? (
                    <a href="/login" className={`inline-flex min-h-12 w-full items-center justify-center rounded-2xl px-4 text-xs font-black transition active:scale-[0.99] ${highlighted ? "bg-accent text-[var(--btn-text)] shadow-md hover:brightness-105" : "border border-border bg-background text-text hover:border-accent hover:text-accent"}`}>
                      {plan.cta || `Choose ${plan.name}`}
                    </a>
                  ) : (
                    <button type="button" disabled className="inline-flex min-h-12 w-full cursor-not-allowed items-center justify-center rounded-2xl border border-border bg-background/70 px-4 text-xs font-black text-text-muted">
                      Coming Soon
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
