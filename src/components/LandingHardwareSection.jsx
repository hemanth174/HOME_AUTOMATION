"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { HARDWARE_CHAPTERS } from "./landing/constants";

const ThreeModelViewer = dynamic(() => import("./ThreeModelViewer"), {
  ssr: false,
});

const HARDWARE_STAGES = [
  {
    id: "v1",
    version: "V1",
    buttonLabel: "Bluetooth",
    title: "Bluetooth prototype",
    summary: "Bluetooth proved the phone-control idea.",
    limitation: "Short range limited control and flexibility.",
    improvement: "Added phone-based ON/OFF control.",
    benefit: "Control an appliance from nearby.",
  },
  {
    id: "v2",
    version: "V2",
    buttonLabel: "ESP32 + Wi-Fi",
    title: "ESP32 architecture",
    summary: "ESP32 became the next hardware base.",
    limitation: "Bluetooth limited control to nearby.",
    improvement: "Wi-Fi enabled remote access.",
    benefit: "Control the system over the home network.",
  },
  {
    id: "v3",
    version: "V3",
    buttonLabel: "Custom PCB",
    title: "Custom VikaTech PCB",
    summary: "A custom PCB unites the system.",
    limitation: "Development boards limited hardware customisation.",
    improvement: "App, local fallback, and switch inputs share one PCB.",
    benefit: "Manual control remains, with room for sensors and OLEDs.",
  },
];

const HARDWARE_MODEL_ROTATION = [0.68, -0.42, -0.03];

export default function LandingHardwareSection() {
  const [activeStageId, setActiveStageId] = useState("v3");
  const [activeModelIndex, setActiveModelIndex] = useState(0);
  const [hardwareVisible, setHardwareVisible] = useState(false);
  const [viewerFallback, setViewerFallback] = useState(false);
  const hardwareRef = useRef(null);
  const stage = HARDWARE_STAGES.find((item) => item.id === activeStageId) ?? HARDWARE_STAGES[2];
  const model = HARDWARE_CHAPTERS[activeModelIndex] ?? HARDWARE_CHAPTERS[0];

  useEffect(() => {
    const section = hardwareRef.current;
    if (!section) return;

    if (typeof IntersectionObserver === "undefined") {
      setHardwareVisible(true);
      return;
    }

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
    return () => {
      reveal.disconnect();
    };
  }, []);

  return (
    <section
      className="mx-auto my-12 w-[calc(100%_-_2rem)] max-w-[1320px] scroll-mt-24 px-4 py-8 text-[#18283d] sm:px-8 sm:py-12 lg:px-12 lg:py-14"
      id="hardware"
      ref={hardwareRef}
      aria-labelledby="vt-hardware-title"
    >
      <div className="grid items-start gap-10 lg:grid-cols-[minmax(0,0.84fr)_minmax(0,1.16fr)] xl:gap-14">
        <div className="min-w-0">
          <header className="grid max-w-2xl gap-4">
            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a85e43]">
              03 / HARDWARE
            </span>
            <h2
              id="vt-hardware-title"
              className="text-[clamp(2.25rem,4vw,3.75rem)] font-semibold leading-[1.06] tracking-[-0.055em] text-[#192c46]"
            >
              From prototype to product.
            </h2>
            <p className="text-[15px] leading-7 text-[#53647a] sm:text-base sm:leading-8">
              The VikaTech hardware evolved through repeated testing and redesign.
              Each version solved a limitation from the previous one, moving the
              project from a simple Bluetooth prototype toward a reliable,
              customizable home-automation system.
            </p>
          </header>

          <nav
            aria-label="Hardware development stages"
            className="mt-7 grid grid-cols-3 border-y border-[#d7e0e9]"
          >
            {HARDWARE_STAGES.map((item) => {
              const selected = item.id === activeStageId;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  aria-controls="vt-hardware-stage-content"
                  onClick={() => setActiveStageId(item.id)}
                  className={`flex min-h-[72px] min-w-0 flex-col items-start justify-center border-b-2 px-1.5 py-3 text-left transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e9c] motion-reduce:transition-none sm:px-3 ${
                    selected
                      ? "border-[#23477f] text-[#23477f]"
                      : "border-transparent text-[#758296] hover:text-[#315e9c]"
                  }`}
                >
                  <span className="text-[9px] font-bold tracking-[0.13em]">
                    {item.version}
                  </span>
                  <span className="mt-1 block w-full break-words text-[10px] font-semibold leading-4 text-pretty sm:text-xs">
                    {item.buttonLabel}
                  </span>
                </button>
              );
            })}
          </nav>

          <article
            id="vt-hardware-stage-content"
            aria-live="polite"
            aria-labelledby="vt-hardware-stage-title"
            className="mt-6"
          >
            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3">
              <span className="min-w-0 break-words text-[9px] font-bold uppercase tracking-[0.12em] text-[#758296]">
                Selected version / {stage.version}
              </span>
              {stage.id === "v3" && (
                <span className="min-w-0 break-words text-[9px] font-bold uppercase tracking-[0.1em] text-[#398158] sm:justify-self-end sm:text-right">
                  Current VikaTech board
                </span>
              )}
            </div>

            <div className="mt-3 grid min-w-0 gap-3">
              <h3
                id="vt-hardware-stage-title"
                className="max-w-full break-words text-pretty text-xl font-semibold leading-[1.15] tracking-[-0.035em] text-[#192c46] sm:text-2xl"
              >
                {stage.version} / {stage.title}
              </h3>
              <p className="max-w-[54ch] break-words text-pretty text-sm leading-6 text-[#53647a] sm:text-[15px] sm:leading-7">
                {stage.summary}
              </p>
            </div>

            <dl className="mt-6 divide-y divide-[#dfe5eb] border-y border-[#dfe5eb]">
              <div className="grid min-w-0 gap-2 py-4 sm:grid-cols-[110px_minmax(0,1fr)] sm:gap-3 md:grid-cols-[125px_minmax(0,1fr)] md:gap-4">
                <dt className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#a85e43]">
                  Limitation
                </dt>
                <dd className="min-w-0 break-words text-[13px] leading-5 text-[#5c6a7d] sm:text-sm">
                  {stage.limitation}
                </dd>
              </div>
              <div className="grid min-w-0 gap-2 py-4 sm:grid-cols-[110px_minmax(0,1fr)] sm:gap-3 md:grid-cols-[125px_minmax(0,1fr)] md:gap-4">
                <dt className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#315e9c]">
                  Improvement
                </dt>
                <dd className="min-w-0 break-words text-[13px] leading-5 text-[#5c6a7d] sm:text-sm">
                  {stage.improvement}
                </dd>
              </div>
              <div className="grid min-w-0 gap-2 py-4 sm:grid-cols-[110px_minmax(0,1fr)] sm:gap-3 md:grid-cols-[125px_minmax(0,1fr)] md:gap-4">
                <dt className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#398158]">
                  User benefit
                </dt>
                <dd className="min-w-0 break-words text-[13px] leading-5 text-[#5c6a7d] sm:text-sm">
                  {stage.benefit}
                </dd>
              </div>
            </dl>

          </article>
        </div>

        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[9px] font-bold uppercase tracking-[0.15em] text-[#758296]">
              Interactive 3D hardware viewer
            </span>
            <span className="text-[9px] font-bold tracking-[0.12em] text-[#315e9c]">
              {model.label}
            </span>
          </div>

          <div
            role="group"
            className="relative h-[320px] min-w-0 overflow-hidden rounded-[24px] border border-[#d4deea] bg-[#f0f3f6] shadow-[0_20px_52px_rgba(29,58,102,0.10)] sm:h-[430px] lg:h-[520px]"
            aria-label={
              viewerFallback
                ? `${model.label} 3D model unavailable; static VikaTech PCB preview shown`
                : `${model.label} interactive hardware model`
            }
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 top-4 z-10 size-56 rounded-full bg-[#adc5e5]/30 blur-3xl"
            />
            <span className="absolute left-4 top-4 z-20 text-[9px] font-bold tracking-[0.14em] text-[#315e9c] sm:left-6 sm:top-6">
              MODEL / {model.label}
            </span>
            <div className="relative h-full w-full overflow-hidden bg-[radial-gradient(circle_at_50%_43%,_#fffaf6,_#e4ebf2_75%)]">
              {hardwareVisible ? (
                <ThreeModelViewer
                  activeModel={model.modelId}
                  autoRotate
                  autoRotateRange={0.14}
                  ariaLabel={`${model.label} interactive 3D hardware model`}
                  fallbackAlt={`Static image of the VikaTech custom PCB, shown because the ${model.label} 3D model is unavailable.`}
                  fallbackSrc="/models/pcb_custom_front.png"
                  modelPath="/models/esp32-devkit-board.glb"
                  modelRotation={HARDWARE_MODEL_ROTATION}
                  modelSize={5.8}
                  onFallbackChange={setViewerFallback}
                  rotateSpeed={0.00045}
                />
              ) : (
                <img
                  className="absolute left-[11%] top-[12%] h-[78%] w-[78%] object-contain drop-shadow-[18px_25px_14px_rgba(26,54,100,0.20)]"
                  src="/models/pcb_custom_front.png"
                  alt="Custom VikaTech PCB board"
                  loading="lazy"
                />
              )}
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex min-h-11 items-center justify-center border-t border-white/70 bg-white/60 px-3 text-center text-[9px] font-bold tracking-[0.14em] text-[#355c91] backdrop-blur sm:text-[10px]">
              {viewerFallback ? "STATIC HARDWARE IMAGE / 3D PREVIEW UNAVAILABLE" : "DRAG TO ROTATE / MODEL PREVIEW"}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#d7e0e9] pt-3">
            <span className="text-[9px] font-bold uppercase tracking-[0.13em] text-[#758296]">
              Choose a model view
            </span>
            <div
              className="flex flex-wrap gap-x-5 gap-y-2"
              role="group"
              aria-label="Choose a 3D hardware model"
            >
              {HARDWARE_CHAPTERS.map((chapter, index) => {
                const selected = activeModelIndex === index;
                return (
                  <button
                    key={chapter.modelId}
                    type="button"
                    onClick={() => setActiveModelIndex(index)}
                    aria-pressed={selected}
                    className={`min-h-11 border-b-2 px-1 text-xs font-semibold transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e9c] motion-reduce:transition-none ${
                      selected
                        ? "border-[#23477f] text-[#23477f]"
                        : "border-transparent text-[#758296] hover:text-[#315e9c]"
                    }`}
                  >
                    {chapter.buttonLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
