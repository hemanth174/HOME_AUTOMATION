"use client";

import { ArrowDown, ArrowRight, ArrowUpRight, Lightbulb } from "lucide-react";

export default function LandingHero({
  heroRef,
  heroLightsOn,
  toggleHeroLights,
  heroKickerRef,
  heroTitleRef,
  heroDescriptionRef,
  heroActionsRef,
  heroLightControlRef,
  heroBottomRef,
}) {
  return (
    <section
      ref={heroRef}
      className={`vt-hero ${heroLightsOn ? "is-lights-on" : "is-lights-off"}`}
      aria-labelledby="vt-hero-title"
    >
      <div
        className="vt-hero-photo"
        role="img"
        aria-label={
          heroLightsOn
            ? "Warmly lit modern home at dusk"
            : "Modern home at dusk with interior lights off"
        }
      >
        <span className="vt-hero-photo-image vt-hero-photo-on" />
        <span className="vt-hero-photo-image vt-hero-photo-off" />
        <span className="vt-hero-photo-image vt-hero-photo-mobile-on" />
        <span className="vt-hero-photo-image vt-hero-photo-mobile-off" />
      </div>
      <div className="vt-hero-content">
        <span ref={heroKickerRef} className="vt-kicker">
          VIKATECH / SMART HOME SYSTEM
        </span>
        <h1 id="vt-hero-title" ref={heroTitleRef}>
          A better way
          <br />
          to feel <em>at home.</em>
        </h1>
        <p ref={heroDescriptionRef}>
          Control your space from the wall or your phone. Thoughtful hardware
          and simple software work together to make everyday living easier.
        </p>
        <div className="vt-hero-actions" ref={heroActionsRef}>
          <a className="vt-button vt-button-dark" href="#experience">
            Discover VikaTech <ArrowRight size={18} aria-hidden="true" />
          </a>
          <a className="vt-button vt-button-light" href="/contact-sales">
            Talk to our team <ArrowUpRight size={18} aria-hidden="true" />
          </a>
        </div>
      </div>
      <div className="vt-hero-light-control" ref={heroLightControlRef}>
        <span className={`vt-hero-light-icon ${heroLightsOn ? "is-on" : ""}`}>
          <Lightbulb size={19} aria-hidden="true" />
        </span>
        <span className="vt-hero-light-copy">
          <small>LIVING ROOM</small>
          <strong aria-live="polite">
            {heroLightsOn ? "Lights are on" : "Lights are off"}
          </strong>
        </span>
        <button
          className="vt-hero-light-toggle"
          type="button"
          role="switch"
          aria-checked={heroLightsOn}
          aria-label={
            heroLightsOn
              ? "Turn the house lights off"
              : "Turn the house lights on"
          }
          onClick={toggleHeroLights}
        >
          <span />
        </button>
      </div>
      <div
        className="vt-hero-bottom !left-0 !right-0 !grid !grid-cols-3 items-center"
        ref={heroBottomRef}
      >
        <a
          className="col-start-2 !h-12 !w-12 translate-y-2 justify-self-center !border-2 !border-white !bg-[#23477f] !text-white shadow-[0_6px_20px_rgba(18,44,82,0.35)] transition-transform duration-200 hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          href="#experience"
          aria-label="Scroll to experience"
        >
          <ArrowDown
            className="!text-white motion-safe:animate-bounce"
            size={22}
            aria-hidden="true"
          />
        </a>
        <span className="col-start-3 mr-[clamp(25px,2.5vw,38px)] justify-self-end">
          <span className="sr-only">Next section: section 1 of 6.</span>
          <span aria-hidden="true">01 / 06</span>
        </span>
      </div>
    </section>
  );
}
