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
    label: "THE BOARD",
    title: "Purpose-built at the switchboard.",
    text: "The compact V4 PCB brings the relay outputs and switch inputs together where they are needed. Each board becomes its own node instead of depending on a bulky central hub.",
  },
  {
    label: "THE CONTROLLER",
    title: "An ESP32 in every node.",
    text: "The ESP32 connects the board to your home network and handles local control. Explore the real 3D module by dragging the model beside this story.",
  },
  {
    label: "THE SUPPLY",
    title: "Steady power for the electronics.",
    text: "A dedicated regulated 5V DC supply powers the low-voltage controller. Your physical switches are still part of the experience when connectivity changes.",
  },
];

const links = [
  { href: "#experience", label: "Experience" },
  { href: "#hardware", label: "The hardware" },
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
    if (!section || typeof IntersectionObserver === "undefined") return;
    const reveal = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setHardwareVisible(true);
          reveal.disconnect();
        }
      },
      { rootMargin: "250px" },
    );
    reveal.observe(section);
    const steps = section.querySelectorAll("[data-chapter]");
    const stepObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0])
          setActiveChapter(Number(visible[0].target.dataset.chapter));
      },
      { rootMargin: "-22% 0px -38% 0px", threshold: [0, 0.25, 0.5] },
    );
    steps.forEach((step) => stepObserver.observe(step));
    return () => {
      reveal.disconnect();
      stepObserver.disconnect();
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
            <span>01 / 04</span>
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
              Three essential pieces, one considered system. Scroll through the
              hardware and drag the interactive model to explore it.
            </p>
          </div>
          <div className="vt-hardware-layout">
            <div
              className="vt-hardware-visual"
              aria-label={`${chapters[activeChapter].label} hardware view`}
            >
              <div className="vt-hardware-canvas">
                {activeChapter < 2 && hardwareVisible ? (
                  <ThreeModelViewer
                    key={activeChapter}
                    modelType={activeChapter === 0 ? "pcb-custom" : "glb"}
                    modelPath={
                      activeChapter === 0
                        ? "/models/pcb_custom_front.png"
                        : "/models/esp32_wroom.glb"
                    }
                    mtlPath={
                      activeChapter === 0
                        ? "/models/pcb_custom_back.png"
                        : undefined
                    }
                    autoRotate
                    rotateSpeed={0.002}
                    isPCB={activeChapter === 0}
                  />
                ) : activeChapter === 2 ? (
                  <div
                    className="vt-power-scene"
                    role="img"
                    aria-label="Illustration of a regulated 5 volt DC supply"
                  >
                    <div className="vt-power-box">
                      <span>VIKATECH / POWER</span>
                      <strong>5V</strong>
                      <small>REGULATED DC SUPPLY</small>
                      <i />
                    </div>
                  </div>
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
                <span>
                  {activeChapter < 2 ? "DRAG TO ROTATE" : "SYSTEM ILLUSTRATION"}
                </span>
                <span>0{activeChapter + 1} / 03</span>
              </div>
            </div>
            <div className="vt-hardware-steps">
              {chapters.map((chapter, index) => (
                <article
                  key={chapter.label}
                  className={`vt-hardware-step ${activeChapter === index ? "is-active" : ""}`}
                  data-chapter={index}
                >
                  <span className="vt-step-count">
                    0{index + 1} / 03 <span>{chapter.label}</span>
                  </span>
                  <h3>{chapter.title}</h3>
                  <p>{chapter.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          className="vt-platform vt-section"
          id="platform"
          aria-labelledby="vt-platform-title"
        >
          <div className="vt-platform-copy">
            <span className="vt-kicker">03 / THE PLATFORM</span>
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
            <span className="vt-kicker">04 / MAKE IT YOURS</span>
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
