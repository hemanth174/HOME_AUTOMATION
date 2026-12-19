import PublicLegalPage from "@/components/PublicLegalPage";

export const metadata = {
  title: "Terms and Conditions",
  description:
    "The terms that apply to your use of VikaTech and its smart home hardware.",
  alternates: { canonical: "/terms-of-service" },
};

const sections = [
  {
    title: "1. Acceptance of Terms",
    description:
      "When you check the acceptance box on the sign-in page, you agree to these Terms and Conditions. If you connect custom hardware to VikaTech, you are responsible for configuring it safely and arranging qualified help for electrical work.",
  },
  {
    title: "2. Hardware Limitations",
    description:
      "Relays and current detectors carry physical operating limits. The software does not prevent electrical overloads. Ensure that your physical breaker sizes and contact ratings match your loads.",
  },
  {
    title: "3. Cloud Connectivity & Data",
    description:
      "Cloud synchronization requires an internet connection and access to the VikaTech service. The Privacy Policy describes how VikaTech handles account and device activity information.",
  },
  {
    title: "4. Subscription & Pre-Orders",
    description:
      "Pre-orders and module purchases are subject to manufacturing timelines. Refunds are issued in full if hardware has not shipped. Newsletter subscriptions can be cancelled at any time.",
  },
  {
    title: "5. Limitation of Liability",
    description:
      "We are not responsible for any physical damages, electrical shocks, fires, or breaker trips caused by custom hardware installations or code deviations.",
  },
  {
    title: "6. Governing Law",
    description:
      "These terms are governed by the laws of India. Any disputes shall be subject to the exclusive jurisdiction of the courts of Hyderabad, Telangana.",
  },
];

export default function TermsOfServicePage() {
  return (
    <PublicLegalPage
      title="Terms and Conditions"
      intro="The terms that apply when you use VikaTech and its smart home hardware."
      sections={sections}
      relatedHref="/privacy-policy"
      relatedLabel="Privacy Policy"
    />
  );
}
