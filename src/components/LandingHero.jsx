"use client";

import { ArrowDown, ArrowRight, MoveUpRight, Radio } from "lucide-react";

export default function LandingHero({ handleScroll }) {
  return (
    <section className="lp-new-hero" aria-labelledby="lp-hero-title">
      <div className="lp-hero-copy">
        <span className="lp-eyebrow"><Radio size={14} aria-hidden="true" /> SMART SPACES, BUILT FROM THE BOARD UP</span>
        <h1 id="lp-hero-title">Your space.<br /><em>In your hands.</em></h1>
        <p>Meet VikaTech: a connected switchboard system that brings everyday control, local resilience, and useful insights into one experience.</p>
        <div className="lp-hero-actions">
          <button type="button" onClick={() => handleScroll("components")} className="lp-action-primary">See how it works <ArrowRight size={18} aria-hidden="true" /></button>
          <a href="/contact-sales" className="lp-action-secondary">Talk to our team <MoveUpRight size={17} aria-hidden="true" /></a>
        </div>
        <div className="lp-hero-proof" aria-label="Key product capabilities">
          <span><b>01</b> Physical + app control</span>
          <span><b>02</b> Distributed ESP32 nodes</span>
          <span><b>03</b> Analytics and automation</span>
        </div>
      </div>
      <div className="lp-hero-art" aria-label="VikaTech custom circuit board illustration">
        <div className="lp-hero-art-grid" />
        <div className="lp-hero-halo" />
        <div className="lp-hero-board"><img src="/models/pcb_custom_front.png" alt="VikaTech custom PCB front view" fetchPriority="high" /></div>
        <span className="lp-hero-art-label lp-hero-label-top">DESIGNED FOR THE REAL WORLD <MoveUpRight size={15} aria-hidden="true" /></span>
        <span className="lp-hero-art-label lp-hero-label-bottom">CUSTOM V4 CIRCUIT BOARD <span>01 / 03</span></span>
      </div>
      <button type="button" className="lp-hero-scroll" onClick={() => handleScroll("commercial")}>Discover the experience <ArrowDown size={16} aria-hidden="true" /></button>
    </section>
  );
}
