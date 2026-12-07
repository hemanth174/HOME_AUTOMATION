"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Lightbulb,
  Menu,
  X,
} from "lucide-react";
import "./landing-experience.css";

const ThreeModelViewer = dynamic(() => import("./ThreeModelViewer"), {
  ssr: false,
});

const chapters = [
  {
    label: "THE VIKA PCB",
    modelId: "pcb",
    title: "Purpose-built at the switchboard.",
    text: "The compact V4 PCB brings relay outputs and switch inputs together inside each switchboard node.",
  },
  {
    label: "ESP32 DEV KIT",
    modelId: "esp32-30pin",
    title: "A 30-pin ESP32 controller.",
    text: "The linked CP2102 development board combines Wi-Fi, Bluetooth, a USB programming interface, and accessible pin rows.",
    sourceHref: "https://quartzcomponents.com/products/esp32-30-pin-development-board-with-wi-fi-and-bluetooth",
  },
  {
    label: "ESP8266 NODEMCU",
    modelId: "esp8266-nodemcu",
    title: "A compact Wi-Fi alternative.",
    text: "The NodeMCU view shows the ESP8266 board layout, CH340 USB-to-serial interface, and the listed 4 MB flash.",
    sourceHref: "https://quartzcomponents.com/products/esp8266-ch340-nodemcu-wi-fi-module?variant=39527216840888",
  },
  {
    label: "5V / 2A SMPS",
    modelId: "smps-5v",
    title: "A regulated 5V supply.",
    text: "Explore the open-board AC-to-DC module listed at 5V and 2A, with its transformer, capacitors, switching parts, and terminals.",
    sourceHref: "https://quartzcomponents.com/products/5v-2a-circuit-switch-power-supply-module-smps-pcb",
  },
];

const links = [
  { href: "#experience", label: "Experience" },
  { href: "#hardware", label: "The hardware" },
  { href: "#continuity", label: "Reliability" },
  { href: "#platform", label: "The platform" },
  { href: "/faq", label: "FAQ" },
];

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeChapter, setActiveChapter] = useState(0);
  const [hardwareVisible, setHardwareVisible] = useState(false);
  const [heroLightPhase, setHeroLightPhase] = useState("off");
  const heroIntroTimers = useRef([]);
  const hardwareRef = useRef(null);
  const heroLightsOn = heroLightPhase === "on";
  const toggleHeroLights = () => {
    heroIntroTimers.current.forEach((timer) => window.clearTimeout(timer));
    heroIntroTimers.current = [];
    setHeroLightPhase((phase) => (phase === "on" ? "off" : "on"));
  };

  useEffect(() => {
    const timer = window.setTimeout(() => setHeroLightPhase("on"), 1500);
    heroIntroTimers.current = [timer];
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const section = hardwareRef.current;
    if (!section) return;

    let reveal;
    if (typeof IntersectionObserver !== "undefined") {
      reveal = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) {
            setHardwareVisible(true);
            reveal.disconnect();
          }
        },
        { rootMargin: "250px" },
      );
      reveal.observe(section);
    }

    const steps = Array.from(section.querySelectorAll("[data-chapter]"));
    let frameId = 0;
    const updateActiveChapter = () => {
      frameId = 0;
      const focusLine = window.innerHeight * 0.48;
      let nearestIndex = 0;
      let nearestDistance = Infinity;

      steps.forEach((step, index) => {
        const rect = step.getBoundingClientRect();
        const distance =
          focusLine < rect.top
            ? rect.top - focusLine
            : focusLine > rect.bottom
              ? focusLine - rect.bottom
              : 0;
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestIndex = index;
        }
      });

      setActiveChapter((current) =>
        current === nearestIndex ? current : nearestIndex,
      );
    };
    const scheduleUpdate = () => {
      if (frameId) return;
      frameId = window.requestAnimationFrame(updateActiveChapter);
    };

    scheduleUpdate();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });
    return () => {
      if (reveal) reveal.disconnect();
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, []);

  return (
    <div className="vt-landing">
      <header className="vt-header">
        <a className="vt-brand" aria-label="VikaTech home">
          <img src="/vikatech_logo.png" alt="VikaTech" />
        </a>
        <nav
          className={`vt-nav ${menuOpen ? "is-open" : ""}`}
          aria-label="Main navigation"
        >
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setMenuOpen(false)}
            >
              {link.label}
            </a>
          ))}
          <a
            className="vt-mobile-contact"
            href="/contact-sales"
            onClick={() => setMenuOpen(false)}
          >
            Talk to us <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </nav>
        <div className="vt-header-actions">
          <a className="vt-signin" href="/login">
            Sign in
          </a>
          <a className="vt-header-cta" href="/contact-sales">
            Get in touch <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
        <button
          className="vt-menu-button"
          type="button"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          {menuOpen ? <X size={23} /> : <Menu size={23} />}
        </button>
      </header>

      <main id="top">
        <section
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
            <span className="vt-kicker">VIKATECH / SMART HOME SYSTEM</span>
            <h1 id="vt-hero-title">
              A better way
              <br />
              to feel <em>at home.</em>
            </h1>
            <p>
              Control your space from the wall or your phone. Thoughtful
              hardware and simple software work together to make everyday living
              easier.
            </p>
            <div className="vt-hero-actions">
              <a className="vt-button vt-button-dark" href="#experience">
                Discover VikaTech <ArrowRight size={18} aria-hidden="true" />
              </a>
              <a className="vt-button vt-button-light" href="/contact-sales">
                Talk to our team <ArrowUpRight size={18} aria-hidden="true" />
              </a>
            </div>
          </div>
          <div className="vt-hero-light-control">
            <span
              className={`vt-hero-light-icon ${heroLightsOn ? "is-on" : ""}`}
            >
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
          <div className="vt-hero-bottom">
            <span>HOME AUTOMATION, MADE HUMAN</span>
            <a href="#experience" aria-label="Scroll to experience">
              <ArrowDown size={19} aria-hidden="true" />
            </a>
            <span>01 / 05</span>
          </div>
        </section>

        <section
          className="vt-intro vt-section"
          id="experience"
          aria-labelledby="vt-intro-title"
        >
          <div className="vt-section-heading">
            <span className="vt-kicker">01 / THE EXPERIENCE</span>
            <h2 id="vt-intro-title">
              Smart when you need it.
              <br />
              <em>Familiar when you don't.</em>
            </h2>
          </div>
          <div className="vt-intro-right">
            <p>
              Good home automation should fit your routine. VikaTech keeps the
              wall switch you already know and adds connected control,
              schedules, and a clearer view of what is happening.
            </p>
            <a className="vt-text-link" href="#hardware">
              See how it works <ArrowRight size={17} aria-hidden="true" />
            </a>
          </div>
          <div className="vt-benefits" aria-label="VikaTech capabilities">
            <div>
              <span>01</span>
              <strong>Control from anywhere</strong>
              <p>Use the app to manage your connected boards.</p>
            </div>
            <div>
              <span>02</span>
              <strong>Keep the wall switch</strong>
              <p>Physical switching remains part of the system.</p>
            </div>
            <div>
              <span>03</span>
              <strong>Make it your routine</strong>
              <p>Set presets, schedules, and alarms for your space.</p>
            </div>
          </div>
        </section>

        <section
          className="vt-hardware vt-section"
          id="hardware"
          ref={hardwareRef}
          aria-labelledby="vt-hardware-title"
        >
          <div className="vt-hardware-heading">
            <span className="vt-kicker">02 / INSIDE THE SYSTEM</span>
            <h2 id="vt-hardware-title">
              The details make
              <br />
              <em>the difference.</em>
            </h2>
            <p>
              Four components, one connected system. Scroll through the hardware
              and drag each persistent 3D model to explore it.
            </p>
          </div>
          <div className="vt-hardware-layout">
            <div
              className="vt-hardware-visual"
              aria-label={chapters[activeChapter].label + " hardware view"}
            >
              <div className="vt-hardware-canvas">
                {hardwareVisible ? (
                  <ThreeModelViewer
                    activeModel={chapters[activeChapter].modelId}
                    autoRotate
                    rotateSpeed={0.0014}
                  />
                ) : (
                  <img
                    className="vt-board-fallback"
                    src="/models/pcb_custom_front.png"
                    alt="Custom VikaTech PCB"
                    loading="lazy"
                  />
                )}
              </div>
              <div className="vt-hardware-caption">
                <span>{chapters[activeChapter].label}</span>
                <span>DRAG TO ROTATE</span>
                <span>0{activeChapter + 1} / 04</span>
              </div>
            </div>
            <div className="vt-hardware-steps">
              {chapters.map((chapter, index) => (
                <article
                  key={chapter.modelId}
                  className={
                    "vt-hardware-step " +
                    (activeChapter === index ? "is-active" : "")
                  }
                  data-chapter={index}
                >
                  <span className="vt-step-count">
                    0{index + 1} / 04 <span>{chapter.label}</span>
                  </span>
                  <h3>{chapter.title}</h3>
                  <p>{chapter.text}</p>
                  {chapter.sourceHref && (
                    <a
                      className="vt-hardware-product-link"
                      href={chapter.sourceHref}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View product reference{" "}
                      <ArrowUpRight size={15} aria-hidden="true" />
                    </a>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          className="vt-resilience vt-section"
          id="continuity"
          aria-labelledby="vt-resilience-title"
        >
          <div className="vt-resilience-heading">
            <div>
              <span className="vt-kicker">03 / WHEN CONNECTIONS CHANGE</span>
              <h2 id="vt-resilience-title">Control keeps a local path.</h2>
            </div>
            <p>
              The earlier VikaTech landing page explained the system's fail-safe
              behavior. Here are the three parts that matter day to day.
            </p>
          </div>
          <div className="vt-resilience-grid">
            <article className="vt-resilience-item">
              <span>LOCAL CONTROL</span>
              <h3>Stay close to the board.</h3>
              <p>
                If the router or internet is unavailable, the ESP32 can expose
                the local HOME-AUTO-LEADER access point for nearby control.
              </p>
            </article>
            <article className="vt-resilience-item">
              <span>RECONNECT</span>
              <h3>Catch up when Wi-Fi returns.</h3>
              <p>
                Switch events made while offline are queued on the node and
                sent to Supabase after the connection returns.
              </p>
            </article>
            <article className="vt-resilience-item">
              <span>WALL SWITCH</span>
              <h3>Keep the familiar control.</h3>
              <p>
                Physical wall switches remain in the loop, while current
                sensing reports the observed load state back to the dashboard.
              </p>
            </article>
          </div>
        </section>

        <section
          className="vt-platform vt-section"
          id="platform"
          aria-labelledby="vt-platform-title"
        >
          <div className="vt-platform-copy">
            <span className="vt-kicker">04 / THE PLATFORM</span>
            <h2 id="vt-platform-title">Your home, in sync.</h2>
            <p>
              Turn a device on, set a routine, or check its history. VikaTech
              brings the daily controls together in a dashboard that works
              across your devices.
            </p>
            <div className="vt-platform-links">
              <a href="/boards">
                Boards <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <a href="/presets">
                Presets <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <a href="/schedules">
                Schedules <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <a href="/analytics">
                Analytics <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <a href="/logs">
                Activity <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            </div>
            <a className="vt-button vt-button-dark" href="/login">
              Open the dashboard <ArrowRight size={18} aria-hidden="true" />
            </a>
          </div>
        </section>

        <section
          className="vt-close vt-section"
          aria-labelledby="vt-close-title"
        >
          <div>
            <span className="vt-kicker">05 / MAKE IT YOURS</span>
            <h2 id="vt-close-title">Ready to make your space feel smarter?</h2>
            <p>
              Tell us about your home or project. We'll help you explore the
              right setup.
            </p>
            <a className="vt-button vt-button-cream" href="/contact-sales">
              Start a conversation <ArrowUpRight size={18} aria-hidden="true" />
            </a>
          </div>
          <div className="vt-close-art">
            <img
              src="/models/pcb_custom_front.png"
              alt="VikaTech custom switchboard PCB"
              loading="lazy"
            />
          </div>
        </section>
      </main>

      <footer className="vt-footer">
        <div className="vt-footer-brand">
          <img src="/vikatech_logo.png" alt="VikaTech" />
          <p>Connected control, designed for real life.</p>
        </div>
        <nav aria-label="Footer navigation">
          <a href="/contact-sales">Contact</a>
          <a href="/faq">FAQ</a>
          <a href="/partner-program">Partners</a>
          <a href="/privacy-policy">Privacy</a>
          <a href="/terms-of-service">Terms</a>
        </nav>
        <span>&copy; {new Date().getFullYear()} VikaTech</span>
      </footer>
    </div>
  );
}
