"use client";

import {
  Activity,
  ArrowRight,
  House,
  Radio,
  Smartphone,
  Zap,
} from "lucide-react";
import LandingClosingCTA from "./LandingClosingCTA";

const ACTIVITY_BARS = [
  "h-[10px]", "h-4", "h-3", "h-[22px]", "h-[15px]", "h-[27px]",
  "h-[19px]", "h-[13px]", "h-[23px]", "h-[17px]", "h-7", "h-[14px]",
];

const FIRST_CUSTOMER_MILESTONES = [
  "Idea",
  "Prototype",
  "Custom hardware",
  "Reliable software",
  "First installation",
];

export default function LandingPlatformSections() {
  return (
    <>
      <section
        className="mx-auto my-12 w-[calc(100%_-_2rem)] max-w-[1320px] scroll-mt-24 px-6 py-12 text-[#18283d] sm:px-10 sm:py-16 lg:px-16 lg:py-20"
        id="platform"
        aria-labelledby="vt-platform-title"
      >
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:gap-14">
          <div className="flex min-w-0 flex-col items-start">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a85e43]">
              04 / THE PLATFORM
            </span>
            <h2
              id="vt-platform-title"
              className="mt-4 text-[clamp(2.25rem,4vw,3.75rem)] font-semibold leading-[1.06] tracking-[-0.055em] text-[#192c46]"
            >
              Home, in sync.
            </h2>
            <p className="mt-5 max-w-xl text-[15px] leading-7 text-[#53647a] sm:text-base sm:leading-8">
              A thoughtful home-automation experience depends on the system
              underneath it. VikaTech evolved from a basic HTML, CSS, and
              JavaScript prototype into a responsive Next.js application.
              PWA capabilities make it feel more app-like and accessible, while
              MQTT-based communication connects the app and devices. Supabase
              supports application data and synchronization.
            </p>

            <div className="mt-7 w-full max-w-xl border-y border-[#e3ddd6] py-4">
              <span className="text-[9px] font-bold uppercase tracking-[0.15em] text-[#8a7c74]">
                Software journey
              </span>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="text-xs font-semibold text-[#667284] sm:text-sm">
                  HTML / CSS / JavaScript
                </span>
                <ArrowRight
                  className="text-[#b76645]"
                  size={17}
                  aria-hidden="true"
                />
                <span className="text-xs font-semibold text-[#315e9c] sm:text-sm">
                  Next.js + PWA
                </span>
              </div>
            </div>

            <a
              className="group mt-7 inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-[#23477f] px-5 text-center text-sm font-semibold !text-white shadow-sm shadow-blue-950/10 transition duration-300 hover:-translate-y-0.5 hover:bg-[#3767ad] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e9c] motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:w-auto"
              href="/login"
            >
              Explore the control dashboard
              <ArrowRight
                className="transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none"
                size={18}
                aria-hidden="true"
              />
            </a>
          </div>

          <div
            className="relative mx-auto w-full max-w-2xl rounded-[28px] border border-[#e6e2de] bg-[#fbfaf8] p-5 shadow-[0_22px_58px_rgba(29,58,102,0.10)] sm:p-7"
            role="img"
            aria-label="Illustrative VikaTech interface showing an online app-to-home connection, living-room light on, and recent device activity. This is an illustration, not a live control panel."
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#e7e2dd] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-[12px] bg-[#23477f] text-sm font-bold text-white">
                  V
                </span>
                <span className="text-sm font-bold text-[#192c46]">
                  VikaTech
                </span>
              </div>
              <span className="inline-flex items-center gap-2 text-[9px] font-bold tracking-[0.12em] text-[#398158]">
                <span aria-hidden="true" className="size-2 rounded-full bg-[#54a475]" />
                ONLINE
              </span>
            </div>

            <div className="mt-5">
              <p className="text-[9px] font-bold uppercase tracking-[0.14em] text-[#8090a3]">
                App to home
              </p>
              <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
                <div className="flex min-w-0 items-center gap-2 text-[#315e9c]">
                  <Smartphone size={20} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-[8px] font-bold tracking-[0.1em] text-[#8a97a7]">
                      APP
                    </span>
                    <span className="block truncate text-xs font-semibold text-[#293d56]">
                      VikaTech
                    </span>
                  </span>
                </div>
                <div className="flex flex-col items-center text-[#315e9c]">
                  <ArrowRight size={17} aria-hidden="true" />
                  <span className="text-[7px] font-bold tracking-[0.08em]">
                    MQTT
                  </span>
                </div>
                <div className="flex min-w-0 items-center justify-end gap-2 text-[#b76645]">
                  <House size={20} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-[8px] font-bold tracking-[0.1em] text-[#8a97a7]">
                      HOME
                    </span>
                    <span className="block truncate text-xs font-semibold text-[#293d56]">
                      Devices
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-y border-[#e7e2dd] py-4">
              <div className="flex items-center gap-3">
                <House size={20} className="text-[#315e9c]" aria-hidden="true" />
                <span>
                  <span className="block text-[8px] font-bold tracking-[0.13em] text-[#8a97a7]">
                    ROOM CONTROL
                  </span>
                  <span className="mt-0.5 block text-sm font-semibold text-[#192c46]">
                    Living room
                  </span>
                </span>
              </div>
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#53647a]">
                <Zap size={15} className="text-[#b76645]" aria-hidden="true" />
                Light
                <span className="ml-1 rounded-full bg-[#fff1e9] px-3 py-1 text-[9px] font-bold tracking-[0.12em] text-[#a85e43]">
                  ON
                </span>
              </span>
            </div>

            <div className="flex min-w-0 items-end justify-between gap-4 pt-4">
              <div className="min-w-0">
                <span className="flex items-center gap-2 text-[8px] font-bold tracking-[0.13em] text-[#8a7c74]">
                  <Activity size={14} className="text-[#b76645]" aria-hidden="true" />
                  RECENT DEVICE ACTIVITY
                </span>
                <span className="mt-1 block text-[10px] text-[#657287]">
                  A small signal of device updates
                </span>
              </div>
              <div className="flex h-9 w-32 shrink-0 items-end gap-1" aria-hidden="true">
                {ACTIVITY_BARS.map((heightClass, index) => (
                  <span
                    key={index}
                    className={"min-w-0 flex-1 rounded-t-sm bg-[#9eb6d7] " + heightClass}
                  />
                ))}
              </div>
            </div>
            <p className="mt-4 border-t border-[#e7e2dd] pt-3 text-[9px] font-semibold text-[#758296]">
              <Radio className="mr-1 inline text-[#315e9c]" size={13} aria-hidden="true" />
              Event-based device updates
              <span className="px-2 text-[#b9c2cb]" aria-hidden="true">·</span>
              Supabase app data and sync
            </p>
          </div>
        </div>

        <div className="mt-14 grid gap-6 border-y border-[#ddd8d2] py-7 lg:grid-cols-[0.8fr_1.2fr] lg:items-center lg:gap-12">
          <div>
            <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#a85e43]">
              Engineering improvement
            </span>
            <h3 className="mt-2 text-xl font-semibold tracking-[-0.035em] text-[#192c46] sm:text-2xl">
              Less polling. Updates when it matters.
            </h3>
            <p className="mt-2 max-w-lg text-xs leading-5 text-[#667284] sm:text-sm">
              The ESP32 originally checked the API every second. The team
              changed to action-based updates when a user acts or a device
              state changes, reducing requests that had nothing new to report.
            </p>
          </div>

          <div className="min-w-0">
            <div className="grid gap-4 sm:grid-cols-2 sm:divide-x sm:divide-[#e3ddd6]">
              <div className="sm:pr-5">
                <span className="text-[9px] font-bold uppercase tracking-[0.13em] text-[#9a6a55]">
                  Earlier
                </span>
                <p className="mt-1 text-xs leading-5 text-[#53647a] sm:text-sm">
                  Constant one-second API polling, even when the state was unchanged.
                </p>
              </div>
              <div className="sm:pl-5">
                <span className="text-[9px] font-bold uppercase tracking-[0.13em] text-[#315e9c]">
                  Improved
                </span>
                <p className="mt-1 text-xs leading-5 text-[#53647a] sm:text-sm">
                  Updates sent when a user action or device-state change occurs.
                </p>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-[9px] font-bold uppercase tracking-[0.13em] text-[#758296]">
                Daily API requests
              </span>
              <span className="text-3xl font-semibold tracking-[-0.06em] text-[#9a6a55] sm:text-4xl">
                30,000+
              </span>
              <span className="text-xs text-[#758296]">to</span>
              <ArrowRight size={17} className="text-[#8a97a7]" aria-hidden="true" />
              <span className="text-3xl font-semibold tracking-[-0.06em] text-[#315e9c] sm:text-4xl">
                ≈1,000
              </span>
              <span className="text-xs text-[#758296]">per day</span>
            </div>
          </div>
        </div>
      </section>

      <section
        className="my-12 bg-[linear-gradient(110deg,_#fbf4ef_0%,_#fffdfa_54%,_#f3f6f9_100%)] py-12 text-[#18283d] sm:py-16 lg:py-20"
        aria-labelledby="vt-first-site-title"
      >
        <div className="mx-auto w-[calc(100%_-_2rem)] max-w-[1320px] px-6 sm:px-10 lg:px-16">
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a85e43]">
                05 / FIRST CUSTOMER SITE
              </span>
              <h2
                id="vt-first-site-title"
                className="mt-4 max-w-2xl text-[clamp(2.2rem,4vw,3.75rem)] font-semibold leading-[1.06] tracking-[-0.055em] text-[#192c46]"
              >
                From a prototype to a real place.
              </h2>
              <h3 className="mt-5 text-lg font-semibold tracking-[-0.025em] text-[#315e9c] sm:text-xl">
                Sunshine Co-Living Hostel
              </h3>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-[#667284] sm:text-base sm:leading-7">
                The first approved VikaTech installation marked a shift from
                an idea and prototype to a functioning home-automation system
                in a real hostel environment. The installation was approved
                for academic use.
              </p>
            </div>

            <figure
              className="relative flex min-h-[220px] min-w-0 items-center justify-center sm:min-h-[270px] lg:min-h-[300px]"
              aria-labelledby="vt-first-site-visual-caption"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-[8%] top-[10%] size-48 rounded-full bg-[#f0d8ca]/45 blur-3xl"
              />
              <House
                className="absolute right-[12%] top-[5%] h-32 w-32 text-[#d9e3ed] sm:h-40 sm:w-40"
                strokeWidth={0.75}
                aria-hidden="true"
              />
              <img
                src="/models/pcb_custom_front.png"
                alt="VikaTech custom PCB developed for the first customer installation"
                className="relative z-10 h-44 w-full max-w-[430px] object-contain drop-shadow-[15px_20px_16px_rgba(26,54,100,0.16)] sm:h-56 lg:h-64"
                loading="lazy"
              />
              <figcaption
                id="vt-first-site-visual-caption"
                className="absolute inset-x-0 bottom-1 text-center text-[9px] font-semibold tracking-[0.08em] text-[#758296] sm:text-[10px]"
              >
                CUSTOM VIKATECH HARDWARE / FIRST APPROVED INSTALLATION
              </figcaption>
            </figure>
          </div>

          <div className="mt-8 grid gap-7 border-y border-[#e4d9d1] py-7 md:grid-cols-[0.68fr_1.32fr] md:items-center md:gap-10">
            <div className="min-w-0">
              <p className="text-4xl font-semibold leading-none tracking-[-0.07em] text-[#315e9c] sm:text-5xl lg:text-6xl">
                6 months
              </p>
              <p className="mt-2 max-w-xs text-xs leading-5 text-[#53647a] sm:text-sm">
                of building, experimenting, redesigning, testing, and iterating.
              </p>
              <p className="mt-4 border-t border-[#e4d9d1] pt-3 text-xs leading-5 text-[#53647a] sm:text-sm">
                Built by <strong className="font-semibold text-[#293d56]">Hemanth Atthuluri</strong> and{" "}
                <strong className="font-semibold text-[#293d56]">LRV Sai Kausthubh</strong> at NIAT.
              </p>
            </div>

            <ol
              className="relative grid gap-5 before:pointer-events-none before:absolute before:bottom-3 before:left-[15px] before:top-3 before:w-px before:bg-[#d9b7a7] before:content-[''] md:grid-cols-5 md:gap-4 md:before:bottom-auto md:before:left-[9%] md:before:right-[9%] md:before:top-[15px] md:before:h-px md:before:w-auto"
              aria-label="Project milestones from idea to first installation"
            >
              {FIRST_CUSTOMER_MILESTONES.map((milestone, index) => (
                <li
                  key={milestone}
                  className="relative flex min-h-9 min-w-0 items-start gap-3 md:flex-col md:gap-3"
                >
                  <span
                    className={
                      "relative z-10 grid size-[31px] shrink-0 place-items-center rounded-full border text-[9px] font-bold " +
                      (index === FIRST_CUSTOMER_MILESTONES.length - 1
                        ? "border-[#23477f] bg-[#23477f] text-white"
                        : "border-[#d4a991] bg-[#fbf4ef] text-[#a85e43]")
                    }
                  >
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 pt-1 text-xs font-semibold leading-5 text-[#293d56] md:pt-0 md:text-[11px] lg:text-xs">
                    {milestone}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <LandingClosingCTA />
    </>
  );
}
