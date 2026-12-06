"use client";

import { Activity, ArrowUpRight, BellRing, ChartNoAxesCombined, ClipboardList, LayoutDashboard, Mic2, SlidersHorizontal } from "lucide-react";

const features = [
  { title: "Live dashboard", description: "See your boards and control connected devices from one place.", href: "/boards", icon: LayoutDashboard },
  { title: "Presets", description: "Save the combinations you use most and run them together.", href: "/presets", icon: SlidersHorizontal },
  { title: "Schedules", description: "Plan routine actions around your day.", href: "/schedules", icon: Activity },
  { title: "Alarms", description: "Set timely triggers for important devices.", href: "/alarms", icon: BellRing },
  { title: "Analytics", description: "Understand usage patterns across your connected space.", href: "/analytics", icon: ChartNoAxesCombined },
  { title: "Activity logs", description: "Review device history and trace what happened.", href: "/logs", icon: ClipboardList },
];

export default function LandingFeatureMap({ router }) {
  return (
    <section className="lp-feature-map" id="features" aria-labelledby="lp-feature-title">
      <div className="lp-feature-heading">
        <div>
          <span className="lp-eyebrow">BEYOND THE SWITCH</span>
          <h2 id="lp-feature-title">One connected experience.</h2>
        </div>
        <p>From the first tap to a complete picture of your space, every part of VikaTech has a purpose. Choose a feature to explore it.</p>
      </div>
      <div className="lp-feature-grid">
        {features.map(({ title, description, href, icon: Icon }, index) => (
          <button type="button" key={href} className="lp-feature-card" onClick={() => router.push(href)}>
            <span className="lp-feature-index">0{index + 1}</span>
            <Icon size={25} strokeWidth={1.5} aria-hidden="true" />
            <strong>{title}</strong>
            <span className="lp-feature-description">{description}</span>
            <ArrowUpRight className="lp-feature-arrow" size={19} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="lp-feature-bottom">
        <span><Mic2 size={19} aria-hidden="true" /> Prefer to speak? Explore the voice experience below.</span>
        <button type="button" className="lp-inline-link" onClick={() => router.push("/faq")}>Questions? Visit the FAQ <ArrowUpRight size={17} aria-hidden="true" /></button>
      </div>
    </section>
  );
}
