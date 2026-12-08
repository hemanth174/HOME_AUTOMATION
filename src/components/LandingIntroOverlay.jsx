"use client";

import {
  INTRO_WORDMARK_SHARPNESS,
  INTRO_WORDMARK_STROKE_WIDTH,
} from "./landing/constants";

function VikaTechIntroMark({ markRef }) {
  const accent = "#078548";
  const deep = "#064c37";
  const leaf = "#16a64e";
  const gradientId = "vika-intro-light";

  return (
    <svg
      ref={markRef}
      className="h-20 w-24 overflow-visible sm:h-28 sm:w-32"
      viewBox="0 0 172 146"
      role="img"
      aria-label="VikaTech smart home mark"
    >
      <defs>
        <linearGradient id={`${gradientId}-roof`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor={deep} />
          <stop offset="1" stopColor={accent} />
        </linearGradient>
        <linearGradient id={`${gradientId}-leaf`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={leaf} />
          <stop offset="1" stopColor={deep} />
        </linearGradient>
        <linearGradient id={`${gradientId}-lamp`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe27a" />
          <stop offset="1" stopColor="#f6a51b" />
        </linearGradient>
      </defs>
      <g
        fill="none"
        stroke={accent}
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path data-intro-mark-stroke d="M24 56 76 15Q84 8 92 15l51 41" />
        <path data-intro-mark-stroke d="M128 31V20h12v26" />
        <path
          data-intro-mark-stroke
          d="M59 54Q84 32 109 54M67 63q17-15 34 0m-23 9q6-6 12 0"
        />
        <path
          data-intro-mark-stroke
          d="M31 67c19-1 39 15 46 51-24-4-43-21-46-51Z"
        />
        <path data-intro-mark-stroke d="M96 68v53q0 6 6 6h22q6 0 6-6V69" />
      </g>
      <g data-intro-mark-fill opacity="0">
        <path
          d="M24 56 76 15Q84 8 92 15l51 41q6 5 1 11-4 5-10 0L84 27 34 67q-6 5-11-1t1-10Z"
          fill={`url(#${gradientId}-roof)`}
        />
        <path d="M128 31V20h12v27h-12Z" fill={deep} />
        <path
          d="M31 67c19-1 39 15 46 51-24-4-43-21-46-51Z"
          fill={`url(#${gradientId}-leaf)`}
        />
        <path d="M96 68h34v53q0 6-6 6h-22q-6 0-6-6Z" fill={deep} />
        <rect
          x="108"
          y="77"
          width="10"
          height="35"
          rx="5"
          fill={`url(#${gradientId}-lamp)`}
        />
        <circle cx="84" cy="76" r="4" fill={accent} />
      </g>
    </svg>
  );
}

export default function LandingIntroOverlay({
  introVisible,
  introRootRef,
  introFrameRef,
  introLightSceneRef,
  introLockupRef,
  introMarkRef,
  introWordmarkRef,
  wordmarkMarkerRef,
}) {
  const wordmarkSharpness = Math.min(
    8,
    Math.max(0, INTRO_WORDMARK_SHARPNESS),
  );
  const useRoundedWordmark = wordmarkSharpness === 0;

  if (!introVisible) return null;

  return (
        <div
          ref={introRootRef}
          aria-hidden="true"
          className="pointer-events-auto fixed inset-0 z-[100] grid place-items-center overflow-hidden bg-[var(--vt-paper)] text-[#104c37]"
        >
          <div className="pointer-events-none absolute inset-0 z-0 grid place-items-center">
            <div
              ref={introFrameRef}
              className="relative aspect-[4/5] w-[min(82vw,420px)] overflow-hidden rounded-[28px] opacity-0 sm:aspect-[1.6] sm:w-[48vw] sm:max-w-[760px]"
            >
              <div
                ref={introLightSceneRef}
                aria-hidden="true"
                className="vt-hero is-lights-off !m-0 !h-full !min-h-0 !w-full !rounded-none"
              >
                <div className="vt-hero-photo">
                  <span className="vt-hero-photo-image vt-hero-photo-on" />
                  <span className="vt-hero-photo-image vt-hero-photo-off" />
                  <span className="vt-hero-photo-image vt-hero-photo-mobile-on" />
                  <span className="vt-hero-photo-image vt-hero-photo-mobile-off" />
                </div>
              </div>
            </div>
          </div>

          <div
            ref={introLockupRef}
            className="relative z-10 flex flex-col items-center gap-0 sm:gap-1"
          >
            <div className="grid size-28 place-items-center overflow-hidden sm:size-36">
              <VikaTechIntroMark markRef={introMarkRef} />
            </div>
            <svg
              ref={introWordmarkRef}
              className="h-auto w-[min(82vw,760px)] overflow-visible"
              viewBox="0 0 920 170"
              role="img"
              aria-label="VIKATECH"
            >
              <g
                fill="none"
                stroke="#078548"
                strokeWidth={INTRO_WORDMARK_STROKE_WIDTH}
                strokeLinecap={useRoundedWordmark ? "round" : "butt"}
                strokeLinejoin={useRoundedWordmark ? "round" : "miter"}
                strokeMiterlimit={Math.max(1, wordmarkSharpness)}
              >
                <path
                  data-pen-stroke
                  pathLength="1"
                  d="M72 28 118 142 164 28"
                />
                <path data-pen-stroke pathLength="1" d="M202 28V142" />
                <path
                  data-pen-stroke
                  pathLength="1"
                  d="M240 28V142m0-58 61-56m-61 56 61 58"
                />
                <path
                  data-pen-stroke
                  pathLength="1"
                  d="m330 142 42-114 42 114m-67-39h50"
                />
                <path data-pen-stroke pathLength="1" d="M448 28h84m-42 0v114" />
                <path
                  data-pen-stroke
                  pathLength="1"
                  d="M566 28v114m0-114h76m-76 56h60m-60 58h76"
                />
                <path
                  data-pen-stroke
                  pathLength="1"
                  d="M742 48c-17-22-46-24-64-11-19 13-20 80 1 95 19 13 46 8 64-12"
                />
                <path
                  data-pen-stroke
                  pathLength="1"
                  d="M770 28v114m80-114v114m-80-58h80"
                />
              </g>
              <circle
                ref={wordmarkMarkerRef}
                cx="72"
                cy="28"
                r="8"
                opacity="0"
              />
            </svg>
          </div>
        </div>
  );
}
