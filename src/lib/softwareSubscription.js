export const DEFAULT_SOFTWARE_SUBSCRIPTION = {
  enabled: true,
  currency: "INR",
  headline: "VikaTech Software Plans",
  subheadline: "Choose the software layer that matches the size and ambition of your connected home.",
  discountBadge: "Save 20% · 2 Months Free",
  plans: [
    {
      id: "starter",
      name: "Software Starter",
      badge: "Essentials",
      description: "The core dashboard for getting your smart home online.",
      monthlyPrice: "₹299",
      yearlyPrice: "₹2,999",
      monthlyPeriod: "/ month",
      yearlyPeriod: "/ year",
      features: [
        "Device dashboard and remote control",
        "Basic schedules and scenes",
        "Secure account and mobile access",
      ],
      cta: "Choose Starter",
      active: false,
      highlighted: false,
    },
    {
      id: "home",
      name: "Software Home",
      badge: "Most Popular",
      description: "The complete software experience for a connected home.",
      monthlyPrice: "₹699",
      yearlyPrice: "₹6,999",
      monthlyPeriod: "/ month",
      yearlyPeriod: "/ year",
      features: [
        "Everything in Starter",
        "Advanced routines and automations",
        "Energy, analytics and activity history",
        "Voice and ESP32 device integrations",
      ],
      cta: "Choose Home",
      active: false,
      highlighted: true,
    },
    {
      id: "pro",
      name: "Software Pro",
      badge: "Advanced",
      description: "More control, insight and automation for larger setups.",
      monthlyPrice: "₹1,499",
      yearlyPrice: "₹14,999",
      monthlyPeriod: "/ month",
      yearlyPeriod: "/ year",
      features: [
        "Everything in Home",
        "Multi-board device fleet management",
        "Priority cloud actions and diagnostics",
        "Advanced monitoring and reports",
      ],
      cta: "Choose Pro",
      active: false,
      highlighted: false,
    },
    {
      id: "business",
      name: "Software Business",
      badge: "Custom setup",
      description: "A tailored control plane for properties, teams and deployments.",
      monthlyPrice: "Contact us",
      yearlyPrice: "Contact us",
      monthlyPeriod: "",
      yearlyPeriod: "",
      features: [
        "Multi-property and team workflows",
        "Custom integrations and onboarding",
        "Deployment guidance and support",
        "Flexible operational requirements",
      ],
      cta: "Talk to us",
      active: false,
      highlighted: false,
    },
  ],
};

const STORAGE_KEY = "vikatech_software_subscription_settings";

export function mergeSoftwareSubscriptionSettings(value = {}) {
  const incoming = value && typeof value === "object" ? value : {};
  return {
    ...DEFAULT_SOFTWARE_SUBSCRIPTION,
    ...incoming,
    plans:
      Array.isArray(incoming.plans) && incoming.plans.length > 0
        ? incoming.plans
        : DEFAULT_SOFTWARE_SUBSCRIPTION.plans,
  };
}

export function getSoftwarePlans(settings = DEFAULT_SOFTWARE_SUBSCRIPTION) {
  const merged = mergeSoftwareSubscriptionSettings(settings);
  return merged.plans.map((plan) => ({
    ...plan,
    active: plan.active === true,
    monthlyPeriod: plan.monthlyPeriod ?? "/ month",
    yearlyPeriod: plan.yearlyPeriod ?? "/ year",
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
}

export function getLocalSoftwareSubscription() {
  if (typeof window === "undefined") return DEFAULT_SOFTWARE_SUBSCRIPTION;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SOFTWARE_SUBSCRIPTION;
    return mergeSoftwareSubscriptionSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_SOFTWARE_SUBSCRIPTION;
  }
}

export function setLocalSoftwareSubscription(settings) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent("vk:software-subscription-change", { detail: settings }));
  } catch {}
}
