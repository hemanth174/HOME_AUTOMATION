"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  Cpu,
  Lightbulb,
  Radio,
  Smartphone,
  ToggleLeft,
} from "lucide-react";

export default function LandingExperienceSections() {
  const experienceRef = useRef(null);
  const [hasObservedExperience, setHasObservedExperience] = useState(false);
  const [experienceRevealed, setExperienceRevealed] = useState(false);

  useEffect(() => {
    const section = experienceRef.current;
    if (!section) return undefined;

    const reduceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduceMotion || typeof IntersectionObserver === "undefined") {
      setHasObservedExperience(true);
      setExperienceRevealed(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        setHasObservedExperience(true);
        if (entry.isIntersecting) {
          setExperienceRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.16, rootMargin: "0px 0px -6% 0px" },
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  const experienceRevealClass =
    !hasObservedExperience || experienceRevealed
      ? "translate-y-0 opacity-100"
      : "translate-y-5 opacity-0";

  return (
    <>
      <section
        ref={experienceRef}
        className="relative isolate mx-auto my-6 w-[calc(100%_-_2rem)] max-w-[1320px] scroll-mt-24 overflow-hidden rounded-[28px] border border-[#eadfd6] bg-[radial-gradient(circle_at_82%_12%,_#f4d8ca_0%,_#fbf8f5_42%,_#fbf8f5_100%)] px-6 py-12 text-[#18283d] sm:px-10 sm:py-16 lg:px-16 lg:py-20"
        id="experience"
        aria-labelledby="vt-intro-title"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-14 -top-14 size-56 rounded-full bg-[#e8a98b]/20 blur-3xl"
        />
        <div
          className={`relative z-10 grid items-center gap-10 transition-[opacity,transform] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transform-none motion-reduce:transition-none lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14 ${experienceRevealClass}`}
        >
          <div className="flex min-w-0 flex-col items-start">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a85e43]">
              01 / THE EXPERIENCE
            </span>
            <h2
              id="vt-intro-title"
              className="mt-5 max-w-[680px] text-[clamp(2.1rem,3vw,3rem)] font-semibold leading-[1.08] tracking-[-0.055em] text-[#192c46]"
            >
              Smart when you need it.
              <span className="mt-1 block text-[#315e9c]">
                Familiar when you don’t.
              </span>
            </h2>
            <p className="mt-5 max-w-[610px] text-[15px] leading-7 text-[#53647a] sm:text-base sm:leading-8">
              VikaTech brings intelligent control into everyday spaces without
              asking people to relearn how their home works. Use the wall switch,
              use the app, or let the system handle routine actions. The
              technology stays in the background while the home remains simple
              and dependable.
            </p>
            <a
              className="group mt-7 inline-flex min-h-12 items-center gap-2 rounded-full border border-[#d9b5a4] bg-white/80 px-5 text-sm font-semibold text-[#315e9c] shadow-sm backdrop-blur transition-[transform,background-color,box-shadow] duration-300 hover:-translate-y-0.5 hover:bg-white hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e9c] motion-reduce:transition-none"
              href="#how-it-works"
            >
              See how it works
              <ArrowRight
                className="transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none"
                size={16}
                aria-hidden="true"
              />
            </a>
          </div>

          <div className="relative min-w-0 rounded-[26px] border border-[#e7e0d8] bg-white/55 p-5 backdrop-blur-sm sm:p-7">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#758296]">
              Three ways to control a space
            </p>
            <ol
              aria-label="Three connected ways to control your home"
              className="relative mt-4 before:pointer-events-none before:absolute before:bottom-9 before:left-[17px] before:top-9 before:w-px before:bg-gradient-to-b before:from-[#d99573] before:via-[#7f9fcd] before:to-[#84b89b] before:content-['']"
            >
              <li className="relative z-10 flex min-h-[82px] items-start gap-4 border-b border-[#e9e2db] py-4 last:border-b-0">
                <span className="grid size-9 shrink-0 place-items-center rounded-full border border-[#e5d8cf] bg-[#fbf8f5] text-[10px] font-bold text-[#a85e43]">
                  01
                </span>
                <div className="min-w-0 pt-0.5">
                  <h3 className="text-sm font-semibold text-[#192c46]">
                    Physical switch
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-[#657287] sm:text-sm">
                    Use the familiar wall switch for local control.
                  </p>
                </div>
              </li>
              <li className="relative z-10 flex min-h-[82px] items-start gap-4 border-b border-[#e9e2db] py-4 last:border-b-0">
                <span className="grid size-9 shrink-0 place-items-center rounded-full border border-[#dce4ef] bg-[#f4f7fb] text-[10px] font-bold text-[#315e9c]">
                  02
                </span>
                <div className="min-w-0 pt-0.5">
                  <h3 className="text-sm font-semibold text-[#192c46]">
                    VikaTech mobile app
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-[#657287] sm:text-sm">
                    Control appliances from your phone.
                  </p>
                </div>
              </li>
              <li className="relative z-10 flex min-h-[82px] items-start gap-4 py-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-full border border-[#e8ddd4] bg-[#fffaf6] text-[10px] font-bold text-[#a85e43]">
                  03
                </span>
                <div className="min-w-0 pt-0.5">
                  <h3 className="text-sm font-semibold text-[#192c46]">
                    Smart automation
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-[#657287] sm:text-sm">
                    Set optional routines for everyday actions.
                  </p>
                </div>
              </li>
            </ol>
          </div>
        </div>
      </section>

        <section
          className="relative isolate mx-auto my-12 w-[calc(100%_-_2rem)] max-w-[1320px] scroll-mt-24 px-6 py-12 text-[#18283d] sm:px-10 sm:py-16 lg:px-16 lg:py-20"
          id="how-it-works"
          aria-labelledby="vt-how-title"
        >
          <div className="relative z-10">
            <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-end lg:gap-12">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a85e43]">
                  02 / THE SYSTEM
                </span>
                <h2
                  id="vt-how-title"
                  className="mt-4 text-[clamp(2rem,3.5vw,3.25rem)] font-semibold leading-[1.08] tracking-[-0.05em] text-[#192c46]"
                >
                  One connected system.
                  <span className="mt-1 block text-[#315e9c]">
                    Built to keep working.
                  </span>
                </h2>
              </div>
              <p className="max-w-[650px] text-[15px] leading-7 text-[#53647a] sm:text-base sm:leading-8">
                VikaTech connects custom hardware, communication software, and
                a simple phone experience into one control system. The app
                makes automation convenient, while local control and physical
                switches keep the basics reliable.
              </p>
            </div>

            <div className="mt-10 border-y border-[#e7e0d8] py-7 sm:mt-12 sm:py-9">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#758296]">
                  From custom hardware to home appliances
                </p>
                <span className="text-[9px] font-bold tracking-[0.12em] text-[#718096]">
                  SYSTEM FLOW / 01–04
                </span>
              </div>
              <ol
                aria-label="VikaTech system flow from custom hardware to home appliances"
                className="relative mt-8 grid grid-cols-1 gap-7 before:pointer-events-none before:absolute before:bottom-8 before:left-[23px] before:top-8 before:w-px before:bg-gradient-to-b before:from-[#d99573] before:via-[#7f9fcd] before:to-[#84b89b] before:content-[''] md:grid-cols-4 md:gap-5 md:before:bottom-auto md:before:left-[12.5%] md:before:right-[12.5%] md:before:top-6 md:before:h-px md:before:w-auto md:before:bg-gradient-to-r"
              >
                {[
                  {
                    title: "Custom PCB",
                    detail: "Connects physical controls and relay outputs.",
                    Icon: Cpu,
                    palette: "text-[#b76645]",
                  },
                  {
                    title: "ESP32 / communication",
                    detail: "Carries commands between the hardware and app.",
                    Icon: Radio,
                    palette: "text-[#315e9c]",
                  },
                  {
                    title: "VikaTech app",
                    detail: "Sends control from a familiar phone interface.",
                    Icon: Smartphone,
                    palette: "text-[#398158]",
                  },
                  {
                    title: "Home appliances",
                    detail: "Lights and other connected appliances respond.",
                    Icon: Lightbulb,
                    palette: "text-[#b76645]",
                  },
                ].map(({ title, detail, Icon, palette }, index, steps) => (
                  <li
                    key={title}
                    className={`relative z-10 flex min-w-0 items-start gap-4 md:flex-col md:items-center md:gap-4 md:text-center ${palette}`}
                  >
                    <span
                      className="relative grid size-12 shrink-0 place-items-center rounded-full bg-[#f7f5f1]"
                    >
                      <Icon size={23} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 pt-0.5 md:pt-0">
                      <span className="block text-[9px] font-bold tracking-[0.14em] text-[#758296]">
                        0{index + 1}
                      </span>
                      <h3 className="mt-1 text-sm font-semibold leading-5 text-[#192c46]">
                        {title}
                      </h3>
                      <p className="mt-1 text-xs leading-5 text-[#657287]">
                        {detail}
                      </p>
                    </div>
                    {index < steps.length - 1 && (
                      <>
                        <ArrowDown
                          className="absolute -bottom-[19px] left-[17px] z-20 -translate-x-1/2 text-[#77889b] md:hidden"
                          size={14}
                          aria-hidden="true"
                        />
                        <ArrowRight
                          className="absolute -right-[18px] top-4 z-20 hidden text-[#77889b] md:block"
                          size={18}
                          aria-hidden="true"
                        />
                      </>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>
    </>
  );
}

export function LandingReliabilitySection() {
  return (
    <section
      id="continuity"
      aria-labelledby="vt-reliability-title"
      className="mx-auto my-12 w-[calc(100%_-_2rem)] max-w-[1320px] px-6 py-12 text-[#18283d] sm:px-10 sm:py-16 lg:px-16"
    >
      <h2 id="vt-reliability-title" className="text-[clamp(2rem,3.5vw,3.25rem)] font-semibold leading-[1.08] tracking-[-0.05em] text-[#192c46]">
        Reliability
      </h2>
      <ul
        aria-label="VikaTech control principles"
        className="mt-6 grid divide-y divide-[#e7e0d8] border-y border-[#e7e0d8] md:grid-cols-3 md:divide-x md:divide-y-0"
      >
        <li className="flex items-start gap-3 py-5 md:pr-6">
          <Smartphone className="mt-1 shrink-0 text-[#315e9c]" size={20} aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[#192c46]">App control</h3>
            <p className="mt-1 text-xs leading-5 text-[#657287] sm:text-sm">
              Control lights and appliances from the VikaTech application.
            </p>
          </div>
        </li>
        <li className="flex items-start gap-3 py-5 md:px-6">
          <Radio className="mt-1 shrink-0 text-[#315e9c]" size={20} aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[#192c46]">Local fallback</h3>
            <p className="mt-1 text-xs leading-5 text-[#657287] sm:text-sm">
              When Wi-Fi or the internet is unavailable, the system can continue operating locally through the device's local network.
            </p>
          </div>
        </li>
        <li className="flex items-start gap-3 py-5 md:pl-6">
          <ToggleLeft className="mt-1 shrink-0 text-[#b76645]" size={21} aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[#192c46]">Manual override</h3>
            <p className="mt-1 text-xs leading-5 text-[#657287] sm:text-sm">
              Physical switches continue to work, so automation never removes the familiar way of controlling the home.
            </p>
          </div>
        </li>
      </ul>

      <ul className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-[9px] font-bold tracking-[0.12em] text-[#61748c] sm:text-[10px]">
        <li className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-[#398158]" />
          LOCAL OPERATION
        </li>
        <li className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-[#315e9c]" />
          PHYSICAL SWITCHES
        </li>
        <li className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-[#b76645]" />
          OPTIONAL AUTOMATION
        </li>
      </ul>
    </section>
  );
}
