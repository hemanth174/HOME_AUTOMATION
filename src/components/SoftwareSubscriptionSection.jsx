"use client";

import { useEffect, useState } from "react";
import { Building2, Check, Gauge, Layers, Package, Sparkles } from "lucide-react";
import {
  DEFAULT_SOFTWARE_SUBSCRIPTION,
  getLocalSoftwareSubscription,
  getSoftwarePlans,
  mergeSoftwareSubscriptionSettings,
} from "@/lib/softwareSubscription";

const PLAN_ICONS = [Gauge, Layers, Sparkles, Building2];
const PLAN_ACCENTS = [
  "border-cyan-500/40 bg-cyan-500/5",
  "border-emerald-500/70 bg-emerald-500/5 ring-1 ring-emerald-500/20",
  "border-violet-500/40 bg-violet-500/5",
  "border-amber-500/40 bg-amber-500/5",
];

export default function SoftwareSubscriptionSection() {
  const [settings, setSettings] = useState(DEFAULT_SOFTWARE_SUBSCRIPTION);
  const [billing, setBilling] = useState("yearly");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/software-subscription");
        const data = await response.json();
        if (active && data.settings) setSettings(mergeSoftwareSubscriptionSettings(data.settings));
      } catch {
        if (active) setSettings(getLocalSoftwareSubscription());
      }
    };
    void load();

    const handleUpdate = (event) => {
      if (event.detail) setSettings(mergeSoftwareSubscriptionSettings(event.detail));
    };
    window.addEventListener("vk:software-subscription-change", handleUpdate);
    return () => {
      active = false;
      window.removeEventListener("vk:software-subscription-change", handleUpdate);
    };
  }, []);

  if (!settings.enabled) return null;

  const plans = getSoftwarePlans(settings);

  return (
    <section id="software-subscription" aria-label="Software subscription plans" className="relative overflow-hidden py-16 sm:py-24">
      <div className="pointer-events-none absolute -top-36 right-1/4 -z-10 h-96 w-96 rounded-full bg-cyan-500/10 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 left-10 -z-10 h-80 w-80 rounded-full bg-emerald-500/10 blur-[100px]" />

      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-1 text-xs font-black uppercase tracking-wider text-cyan-600 dark:text-cyan-300">
            <Package size={14} />
            <span>Software Plans</span>
          </div>
          <h2 className="mt-4 text-3xl font-black tracking-tight text-text sm:text-4xl lg:text-5xl">{settings.headline}</h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm font-medium leading-relaxed text-text-muted sm:text-base">{settings.subheadline}</p>

          <div className="mt-8 inline-flex items-center rounded-2xl border border-border bg-card/80 p-1.5 shadow-sm backdrop-blur-md">
            {['monthly', 'yearly'].map((option) => (
              <button key={option} type="button" onClick={() => setBilling(option)} className={`rounded-xl px-5 py-2.5 text-xs font-black capitalize transition-all ${billing === option ? "bg-accent text-[var(--btn-text)] shadow-sm" : "text-text-muted hover:text-text"}`}>
                {option} billing
                {option === "yearly" && settings.discountBadge && <span className="ml-2 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-500">{settings.discountBadge}</span>}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4 lg:gap-7">
          {plans.map((plan, index) => {
            const Icon = PLAN_ICONS[index % PLAN_ICONS.length];
            const price = billing === "monthly" ? plan.monthlyPrice : plan.yearlyPrice;
            const period = billing === "monthly" ? plan.monthlyPeriod : plan.yearlyPeriod;
            const features = billing === "monthly" ? plan.monthlyFeatures : plan.yearlyFeatures;
            const highlighted = plan.highlighted || (billing === "yearly" && plan.id === "home");

            return (
              <article key={plan.id} className={`relative flex min-h-[400px] flex-col justify-between rounded-3xl border bg-card p-6 shadow-sm transition-all sm:p-7 ${highlighted ? PLAN_ACCENTS[index % PLAN_ACCENTS.length] : "border-border hover:border-accent/40"}`}>
                {!plan.active && <div className="absolute inset-0 z-10 flex items-center justify-center rounded-3xl bg-background/25 backdrop-blur-[2px]"><span className="rounded-full border border-border bg-card/90 px-4 py-2 text-xs font-black uppercase tracking-wider text-text-muted shadow-lg">Coming Soon</span></div>}
                {plan.badge && <span className="absolute -top-3.5 right-5 rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-white shadow-md">{plan.badge}</span>}
                <div>
                  <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10 text-cyan-500"><Icon size={18} /></div>
                  <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-black text-text sm:text-xl">{plan.name}</h3><p className="mt-1 text-xs font-medium leading-relaxed text-text-muted">{plan.description}</p></div><span className="rounded-full border border-border bg-background px-2.5 py-1 text-[9px] font-black uppercase text-text-muted">{billing}</span></div>
                  <div className="mt-6 flex flex-wrap items-baseline gap-1.5"><span className="font-mono text-3xl font-black text-text sm:text-4xl">{price}</span>{period && <span className="text-xs font-bold text-text-muted">{period}</span>}</div>
                  <div className="mt-6 space-y-3 border-t border-border/60 pt-6"><p className="text-[10px] font-black uppercase tracking-wider text-text-muted">What's included</p>{features.map((feature, featureIndex) => <div key={`${plan.id}-${featureIndex}`} className="flex items-start gap-2.5 text-xs font-semibold text-text"><Check size={16} className="mt-0.5 shrink-0 text-emerald-500" /><span>{feature}</span></div>)}</div>
                </div>
                {plan.active ? <a href="/login" className={`mt-8 inline-flex min-h-12 w-full items-center justify-center rounded-2xl px-4 text-xs font-black transition active:scale-[0.99] ${highlighted ? "bg-accent text-[var(--btn-text)] shadow-md hover:brightness-105" : "border border-border bg-background text-text hover:border-accent hover:text-accent"}`}>{plan.cta || `Choose ${plan.name}`}</a> : <button type="button" disabled className="mt-8 inline-flex min-h-12 w-full cursor-not-allowed items-center justify-center rounded-2xl border border-border bg-background/70 px-4 text-xs font-black text-text-muted">Coming Soon</button>}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
