"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUpRight, CircuitBoard, Cpu, PlugZap } from "lucide-react";

const stages = [
  {
    number: "01",
    title: "A board for every switchboard.",
    body: "The custom PCB brings relay control, switch inputs, and status feedback together in a compact distributed node. That means less wiring across your space.",
    label: "Custom V4 PCB",
    icon: CircuitBoard,
  },
  {
    number: "02",
    title: "An ESP32 at the centre.",
    body: "Each node uses an ESP32 to connect over Wi-Fi, respond to commands, and run local automation. Shift registers leave more pins available for future sensors.",
    label: "ESP32 controller",
    icon: Cpu,
  },
  {
    number: "03",
    title: "A steady 5V supply.",
    body: "A dedicated regulated power supply feeds the low-voltage electronics. Physical wall switches remain available when connectivity is interrupted.",
    label: "Regulated 5V DC",
    icon: PlugZap,
  },
];

export default function LandingHardwareStory({ handleScroll }) {
  const sectionRef = useRef(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || typeof IntersectionObserver === "undefined") return;
    const steps = Array.from(section.querySelectorAll("[data-hardware-step]"));
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) setActive(Number(visible[0].target.dataset.hardwareStep));
      },
      { rootMargin: "-25% 0px -35% 0px", threshold: [0, 0.25, 0.5] },
    );
    steps.forEach((step) => observer.observe(step));
    return () => observer.disconnect();
  }, []);

  return (
    <section id="components" ref={sectionRef} className="lp-story" aria-labelledby="lp-story-title">
      <div className="lp-story-intro">
        <span className="lp-eyebrow">THE HARDWARE, EXPLAINED</span>
        <h2 id="lp-story-title">From power to possibility.</h2>
        <p>Follow the three parts that make a VikaTech switchboard work. Scroll to see the system come together.</p>
        <span className="lp-story-scroll"><ArrowDown size={16} aria-hidden="true" /> Scroll to explore</span>
      </div>
      <div className="lp-story-layout">
        <div className="lp-story-stage" aria-label={stages[active].label}>
          <div className="lp-story-stage-inner" data-active={active}>
            <div className="lp-story-orbit lp-story-orbit-one" />
            <div className="lp-story-orbit lp-story-orbit-two" />
            <div className="lp-story-pcb" aria-hidden="true"><img src="/models/pcb_custom_front.png" alt="" loading="lazy" /></div>
            <div className="lp-story-chip" aria-hidden="true"><span>ESP32</span><small>Wi-Fi controller</small></div>
            <div className="lp-story-power" aria-hidden="true"><span className="lp-power-led" /><strong>5V</strong><small>DC SUPPLY</small></div>
            <div className="lp-story-trace lp-story-trace-a" />
            <div className="lp-story-trace lp-story-trace-b" />
          </div>
          <div className="lp-story-stage-footer"><span>VIKATECH / SYSTEM VIEW</span><strong>{stages[active].label}</strong><span>0{active + 1} / 03</span></div>
        </div>
        <div className="lp-story-steps">
          {stages.map((step, index) => {
            const Icon = step.icon;
            return (
              <article key={step.number} data-hardware-step={index} className={`lp-story-step ${active === index ? "is-active" : ""}`}>
                <div className="lp-story-step-label"><span>{step.number} / 03</span><Icon size={22} strokeWidth={1.6} aria-hidden="true" /></div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
                {index === stages.length - 1 && (
                  <button type="button" onClick={() => handleScroll("showcase3d")} className="lp-inline-link">
                    Explore the actual 3D models <ArrowUpRight size={17} aria-hidden="true" />
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
