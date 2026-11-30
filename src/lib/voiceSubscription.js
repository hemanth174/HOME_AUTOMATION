export const DEFAULT_VOICE_SUBSCRIPTION = {
  enabled: true,
  monthlyPrice: "₹499",
  yearlyPrice: "₹4,999",
  monthlyPeriod: "/ month",
  yearlyPeriod: "/ year",
  currency: "INR",
  discountBadge: "Save 20% · 2 Months Free",
  headline: "VikaTech Voice Intelligence",
  subheadline: "Control your entire home with natural voice commands. Choose the subscription that fits your space.",
  monthlyFeatures: [
    "Unlimited natural voice commands",
    "Real-time room & device control",
    "Custom schedule & alarm routines",
    "Local mesh offline voice fallback",
    "Mobile web & desktop voice mic",
  ],
  yearlyFeatures: [
    "Everything in Monthly Plan",
    "2 Months completely free",
    "Priority Sarvam AI neural processing",
    "Multi-room synchronized voice routines",
    "VIP 24/7 dedicated engineering support",
  ],
  // These are intentionally editable defaults. The admin can change the
  // names, prices, descriptions and feature lists before publishing them.
  plans: [
    {
      id: "starter",
      name: "Voice Starter",
      badge: "Essentials",
      description: "A focused voice-control plan for smaller setups.",
      monthlyPrice: "₹199",
      yearlyPrice: "₹1,999",
      monthlyPeriod: "/ month",
      yearlyPeriod: "/ year",
      features: [
        "Voice control for essential devices",
        "Custom scenes and schedules",
        "Mobile web voice control",
      ],
      cta: "Choose Starter",
      active: false,
      highlighted: false,
    },
    {
      id: "home",
      name: "Voice Home",
      badge: "Most Popular",
      description: "Complete voice automation for a connected home.",
      monthlyPrice: "₹499",
      yearlyPrice: "₹4,999",
      monthlyPeriod: "/ month",
      yearlyPeriod: "/ year",
      monthlyFeatures: [
        "Unlimited natural voice commands",
        "Real-time room & device control",
        "Custom schedule & alarm routines",
        "Local mesh offline voice fallback",
        "Mobile web & desktop voice mic",
      ],
      yearlyFeatures: [
        "Everything in Monthly Plan",
        "2 Months completely free",
        "Priority Sarvam AI neural processing",
        "Multi-room synchronized voice routines",
        "VIP 24/7 dedicated engineering support",
      ],
      cta: "Choose Home",
      active: false,
      highlighted: true,
    },
    {
      id: "pro",
      name: "Voice Pro",
      badge: "Multi-room",
      description: "Advanced coverage for larger homes and device fleets.",
      monthlyPrice: "₹999",
      yearlyPrice: "₹9,999",
      monthlyPeriod: "/ month",
      yearlyPeriod: "/ year",
      features: [
        "Everything in Voice Home",
        "Expanded multi-room device coverage",
        "Priority automation processing",
        "Advanced routines and device groups",
      ],
      cta: "Choose Pro",
      active: false,
      highlighted: false,
    },
    {
      id: "business",
      name: "Voice Business",
      badge: "Custom setup",
      description: "A tailored voice automation setup for teams and properties.",
      monthlyPrice: "Contact us",
      yearlyPrice: "Contact us",
      monthlyPeriod: "",
      yearlyPeriod: "",
      features: [
        "Property-wide device orchestration",
        "Custom onboarding and integrations",
        "Dedicated deployment guidance",
        "Flexible team and site requirements",
      ],
      cta: "Talk to us",
      active: false,
      highlighted: false,
    },
  ],
};

const STORAGE_KEY = "vikatech_voice_subscription_settings";

export function mergeVoiceSubscriptionSettings(value = {}) {
  const incoming = value && typeof value === "object" ? value : {};
  return {
    ...DEFAULT_VOICE_SUBSCRIPTION,
    ...incoming,
    plans:
      Array.isArray(incoming.plans) && incoming.plans.length > 0
        ? incoming.plans
        : DEFAULT_VOICE_SUBSCRIPTION.plans,
  };
}

export function getVoicePlans(settings = DEFAULT_VOICE_SUBSCRIPTION) {
  const merged = mergeVoiceSubscriptionSettings(settings);
  const plans = merged.plans.map((plan) => ({
    ...plan,
    active: plan.active === true,
    monthlyPeriod: plan.monthlyPeriod ?? merged.monthlyPeriod,
    yearlyPeriod: plan.yearlyPeriod ?? merged.yearlyPeriod,
    monthlyFeatures: Array.isArray(plan.monthlyFeatures)
      ? plan.monthlyFeatures
      : Array.isArray(plan.features)
        ? plan.features
        : [],
    yearlyFeatures: Array.isArray(plan.yearlyFeatures)
      ? plan.yearlyFeatures
      : Array.isArray(plan.features)
        ? plan.features
        : [],
  }));

  // Keep the original admin price/feature fields compatible with the Home
  // tier, even when settings were saved before the plan catalog existed.
  return plans.map((plan) => {
    if (plan.id !== "home") return plan;
    return {
      ...plan,
      monthlyPrice: merged.monthlyPrice || plan.monthlyPrice,
      yearlyPrice: merged.yearlyPrice || plan.yearlyPrice,
      monthlyPeriod: merged.monthlyPeriod || plan.monthlyPeriod,
      yearlyPeriod: merged.yearlyPeriod || plan.yearlyPeriod,
      monthlyFeatures: Array.isArray(merged.monthlyFeatures)
        ? merged.monthlyFeatures
        : plan.monthlyFeatures,
      yearlyFeatures: Array.isArray(merged.yearlyFeatures)
        ? merged.yearlyFeatures
        : plan.yearlyFeatures,
    };
  });
}

export function getLocalVoiceSubscription() {
  if (typeof window === "undefined") return DEFAULT_VOICE_SUBSCRIPTION;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_VOICE_SUBSCRIPTION;
    return mergeVoiceSubscriptionSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_VOICE_SUBSCRIPTION;
  }
}

export function setLocalVoiceSubscription(settings) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent("vk:voice-subscription-change", { detail: settings }));
  } catch {}
}
