"use client";

import { useEffect, useState } from "react";
import { Check, EyeOff, LoaderCircle, Package, Save, Sparkles } from "lucide-react";
import {
  DEFAULT_SOFTWARE_SUBSCRIPTION,
  getSoftwarePlans,
  mergeSoftwareSubscriptionSettings,
  setLocalSoftwareSubscription,
} from "@/lib/softwareSubscription";

const EDITABLE_PLAN_IDS = ["starter", "home", "pro", "business"];

export default function AdminSoftwarePlans({ accessToken, onNotice }) {
  const [settings, setSettings] = useState(DEFAULT_SOFTWARE_SUBSCRIPTION);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewBilling, setPreviewBilling] = useState("monthly");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/admin/software-subscription", {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load software plans");
        if (active && data.settings) setSettings(mergeSoftwareSubscriptionSettings(data.settings));
      } catch (error) {
        if (active && error.message) onNotice?.(error.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    if (accessToken) void load();
    return () => {
      active = false;
    };
  }, [accessToken, onNotice]);

  const plans = getSoftwarePlans(settings);

  const updatePlan = (planId, patch) => {
    setSettings((current) => ({
      ...current,
      plans: getSoftwarePlans(current).map((plan) =>
        plan.id === planId ? { ...plan, ...patch } : plan,
      ),
    }));
  };

  const updatePlanFeatures = (planId, value) => {
    const features = value
      .split("\n")
      .map((feature) => feature.trim())
      .filter(Boolean);
    updatePlan(planId, { features, monthlyFeatures: features, yearlyFeatures: features });
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const response = await fetch("/api/admin/software-subscription", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(settings),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save software plans");
      const saved = mergeSoftwareSubscriptionSettings(data.settings);
      setSettings(saved);
      setLocalSoftwareSubscription(saved);
      onNotice?.("Software plans saved and published.");
    } catch (error) {
      onNotice?.(error.message || "Could not save software plans");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card p-12 text-center text-sm text-text-muted">
        <LoaderCircle className="mb-3 animate-spin text-accent" size={28} />
        <p className="text-base font-black text-text">Loading Software Plans…</p>
      </div>
    );
  }

  return (
    <section className="space-y-6">
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="border-b border-border p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/10 text-cyan-500">
                  <Package size={17} />
                </div>
                <h2 className="text-base font-black text-text sm:text-lg">Software Plans</h2>
              </div>
              <p className="mt-1 max-w-2xl text-xs font-medium leading-5 text-text-muted">
                Manage the software subscription catalog separately from Voice Plans. Changes publish to the landing page.
              </p>
            </div>

            <div className="flex items-center gap-3 rounded-xl border border-border bg-background p-2 px-3">
              <span className="text-xs font-black text-text">
                {settings.enabled ? "Panel Active" : "Panel Disabled"}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.enabled}
                onClick={() => setSettings((current) => ({ ...current, enabled: !current.enabled }))}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${settings.enabled ? "bg-emerald-500" : "bg-zinc-700"}`}
              >
                <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-md transition-transform ${settings.enabled ? "translate-x-5" : "translate-x-0"}`} />
              </button>
            </div>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-5 p-4 sm:p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="space-y-1.5 text-[11px] font-black uppercase tracking-wider text-text-muted">
              Public heading
              <input
                type="text"
                value={settings.headline}
                onChange={(event) => setSettings((current) => ({ ...current, headline: event.target.value }))}
                className="min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm font-black normal-case tracking-normal text-text outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1.5 text-[11px] font-black uppercase tracking-wider text-text-muted">
              Yearly savings badge
              <input
                type="text"
                value={settings.discountBadge}
                onChange={(event) => setSettings((current) => ({ ...current, discountBadge: event.target.value }))}
                className="min-h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm font-black normal-case tracking-normal text-text outline-none focus:border-accent"
              />
            </label>
            <label className="space-y-1.5 text-[11px] font-black uppercase tracking-wider text-text-muted sm:col-span-2">
              Public subheading
              <textarea
                rows={2}
                value={settings.subheadline}
                onChange={(event) => setSettings((current) => ({ ...current, subheadline: event.target.value }))}
                className="w-full resize-none rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm font-medium normal-case tracking-normal text-text outline-none focus:border-accent"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {plans.filter((plan) => EDITABLE_PLAN_IDS.includes(plan.id)).map((plan) => (
              <article key={plan.id} className="space-y-3 rounded-2xl border border-border bg-background/60 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3">
                  <span className="rounded-full bg-cyan-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-cyan-600 dark:text-cyan-300">
                    {plan.id} tier
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-label={`${plan.active ? "Deactivate" : "Activate"} ${plan.name}`}
                    aria-checked={plan.active}
                    onClick={() => updatePlan(plan.id, { active: !plan.active })}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-black transition ${plan.active ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500" : "border-border bg-card text-text-muted"}`}
                  >
                    {plan.active ? "Deactivate plan" : "Activate plan"}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="text-[10px] font-black uppercase tracking-wider text-text-muted">
                    Plan name
                    <input
                      type="text"
                      value={plan.name || ""}
                      onChange={(event) => updatePlan(plan.id, { name: event.target.value })}
                      className="mt-1.5 min-h-10 w-full rounded-xl border border-border bg-card px-3 text-xs font-black normal-case tracking-normal text-text outline-none focus:border-accent"
                    />
                  </label>
                  <label className="text-[10px] font-black uppercase tracking-wider text-text-muted">
                    Badge
                    <input
                      type="text"
                      value={plan.badge || ""}
                      onChange={(event) => updatePlan(plan.id, { badge: event.target.value })}
                      className="mt-1.5 min-h-10 w-full rounded-xl border border-border bg-card px-3 text-xs font-bold normal-case tracking-normal text-text outline-none focus:border-accent"
                    />
                  </label>
                  <label className="text-[10px] font-black uppercase tracking-wider text-text-muted">
                    Monthly price
                    <input
                      type="text"
                      value={plan.monthlyPrice || ""}
                      onChange={(event) => updatePlan(plan.id, { monthlyPrice: event.target.value })}
                      className="mt-1.5 min-h-10 w-full rounded-xl border border-border bg-card px-3 text-xs font-black normal-case tracking-normal text-text outline-none focus:border-accent"
                    />
                  </label>
                  <label className="text-[10px] font-black uppercase tracking-wider text-text-muted">
                    Yearly price
                    <input
                      type="text"
                      value={plan.yearlyPrice || ""}
                      onChange={(event) => updatePlan(plan.id, { yearlyPrice: event.target.value })}
                      className="mt-1.5 min-h-10 w-full rounded-xl border border-border bg-card px-3 text-xs font-black normal-case tracking-normal text-text outline-none focus:border-accent"
                    />
                  </label>
                </div>

                <label className="block text-[10px] font-black uppercase tracking-wider text-text-muted">
                  Description
                  <textarea
                    rows={2}
                    value={plan.description || ""}
                    onChange={(event) => updatePlan(plan.id, { description: event.target.value })}
                    className="mt-1.5 w-full resize-none rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium normal-case tracking-normal text-text outline-none focus:border-accent"
                  />
                </label>

                <label className="block text-[10px] font-black uppercase tracking-wider text-text-muted">
                  Features · one per line
                  <textarea
                    rows={4}
                    value={(plan.features || plan.monthlyFeatures || []).join("\n")}
                    onChange={(event) => updatePlanFeatures(plan.id, event.target.value)}
                    className="mt-1.5 w-full resize-y rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium leading-relaxed normal-case tracking-normal text-text outline-none focus:border-accent"
                  />
                </label>
              </article>
            ))}
          </div>

          <div className="flex flex-col gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-text-muted">
              {settings.enabled ? <><Check size={14} className="text-emerald-500" /> Visible on landing page</> : <><EyeOff size={14} /> Hidden from landing page</>}
            </div>
            <button type="submit" disabled={saving} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-xs font-black text-[var(--btn-text)] shadow-sm transition hover:brightness-105 disabled:opacity-50">
              {saving ? <LoaderCircle size={15} className="animate-spin" /> : <Save size={15} />}
              {saving ? "Saving Changes…" : "Save & Publish Software Plans"}
            </button>
          </div>
        </form>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between border-b border-border/60 pb-3">
          <div className="flex items-center gap-2"><Sparkles size={16} className="text-cyan-500" /><h3 className="text-sm font-black uppercase tracking-wider text-text">Live software preview</h3></div>
          <span className="text-[11px] font-medium text-text-muted">{settings.enabled ? "Displayed on site" : "Currently hidden on site"}</span>
        </div>

        <div className="mb-5 flex justify-center">
          <div className="inline-flex rounded-2xl border border-border bg-background p-1 shadow-sm">
            {['monthly', 'yearly'].map((billing) => (
              <button key={billing} type="button" onClick={() => setPreviewBilling(billing)} className={`rounded-xl px-4 py-2 text-xs font-black capitalize transition ${previewBilling === billing ? "bg-accent text-[var(--btn-text)]" : "text-text-muted hover:text-text"}`}>
                {billing} billing
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {plans.map((plan) => {
            const price = previewBilling === "monthly" ? plan.monthlyPrice : plan.yearlyPrice;
            const period = previewBilling === "monthly" ? plan.monthlyPeriod : plan.yearlyPeriod;
            const features = previewBilling === "monthly" ? plan.monthlyFeatures : plan.yearlyFeatures;
            const highlighted = plan.highlighted || (previewBilling === "yearly" && plan.id === "home");
            return (
              <article key={plan.id} className={`relative flex min-h-[300px] flex-col justify-between rounded-2xl border p-5 ${highlighted ? "border-cyan-500/70 bg-cyan-500/5 ring-1 ring-cyan-500/20" : "border-border bg-background/50"}`}>
                {!plan.active && <div className="absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-background/25 backdrop-blur-[2px]"><span className="rounded-full border border-border bg-card/90 px-4 py-2 text-xs font-black uppercase tracking-wider text-text-muted shadow-lg">Coming Soon</span></div>}
                {plan.badge && <span className="absolute -top-3 right-4 rounded-full bg-cyan-500 px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-white shadow-md">{plan.badge}</span>}
                <div>
                  <h4 className="text-base font-black text-text">{plan.name}</h4>
                  <div className="mt-3 flex flex-wrap items-baseline gap-1"><span className="font-mono text-2xl font-black text-text">{price}</span>{period && <span className="text-xs font-bold text-text-muted">{period}</span>}</div>
                  <p className="mt-2 text-xs font-medium text-text-muted">{plan.description}</p>
                  <div className="mt-4 space-y-2 border-t border-border/70 pt-4">
                    {features.map((feature, index) => <div key={`${plan.id}-${index}`} className="flex items-start gap-2 text-xs font-semibold text-text"><Check size={14} className="mt-0.5 shrink-0 text-emerald-500" /><span>{feature}</span></div>)}
                  </div>
                </div>
                <button type="button" disabled={!plan.active} className={`mt-5 w-full rounded-xl py-3 text-xs font-black ${!plan.active ? "cursor-not-allowed border border-border bg-background/70 text-text-muted" : highlighted ? "bg-accent text-[var(--btn-text)]" : "border border-border bg-background text-text"}`}>{plan.active ? plan.cta || `Choose ${plan.name}` : "Coming Soon"}</button>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
