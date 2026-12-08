export const INTRO_SESSION_KEY = "vikatech-cinematic-intro-v2";
export const INTRO_COMPLETE_AT = 6500;
export const INTRO_WORDMARK_START = 760;
export const INTRO_WORDMARK_STROKE_WIDTH = 20;
// 0 keeps the original rounded, bold wordmark; higher values enable sharp miter joins.
export const INTRO_WORDMARK_SHARPNESS = 0;
export const INTRO_STROKE_DURATION = 255;
export const INTRO_STROKE_GAP = 25;
export const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";

export const LANDING_LINKS = [
  { href: "#experience", label: "Experience" },
  { href: "#hardware", label: "The hardware" },
  { href: "#continuity", label: "Reliability" },
  { href: "#platform", label: "The platform" },
  { href: "/faq", label: "FAQ" },
];

export const HARDWARE_CHAPTERS = [
  {
    label: "VIKATECH PCB",
    modelId: "pcb",
    buttonLabel: "VikaTech PCB",
  },
  {
    label: "ESP32 DEV KIT",
    modelId: "esp32-devkit",
    buttonLabel: "ESP32 DevKit",
  },
];
