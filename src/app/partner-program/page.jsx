import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  Boxes,
  Building2,
  Headset,
  Layers3,
} from "lucide-react";
import PublicSitePage from "@/components/PublicSitePage";

export const metadata = {
  title: "Partner Program",
  description: "Plan smart home installations, hardware supply, and pilot projects with VikaTech.",
  alternates: { canonical: "/partner-program" },
};

const partnerInquiry = "/contact-sales?category=builder";
const primaryAction = "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#18283d] px-6 py-3 text-sm font-bold text-[#fff] transition-colors hover:bg-[#315e9c] motion-reduce:transition-none";

const benefits = [
  {
    icon: Building2,
    title: "Plan for new builds and retrofits",
    description: "Discuss switchboard upgrades and smart controls as part of your electrical plan, whether it’s a new property or an existing site.",
  },
  {
    icon: Boxes,
    title: "Source hardware at project scale",
    description: "Ask about volume pricing for VikaTech switchboards and relay modules based on unit counts and rollout plans.",
  },
  {
    icon: Headset,
    title: "Support your installation team",
    description: "Talk through installation requirements, firmware, and hardware integration with the VikaTech team before deployment.",
  },
  {
    icon: Layers3,
    title: "Explore tailored options",
    description: "Discuss co-branding and energy reporting requirements for projects that need them.",
  },
];

const steps = [
  { title: "Share your project", description: "Tell us the project type, number of units, and expected timeline." },
  { title: "Plan the installation", description: "We’ll discuss hardware, integration requirements, and a suitable pilot." },
  { title: "Pilot and roll out", description: "Start with a reference site and use what you learn to plan the wider rollout." },
];

function PartnerIntro() {
  return (
    <section aria-labelledby="partner-title" className="grid items-center gap-7 pb-[clamp(2.75rem,7vw,6.5rem)] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] lg:gap-12">
      <div className="min-w-0">
        <p className="mb-3 font-label-caps text-xs font-bold tracking-[.13em] text-[#315e9c] uppercase">
          VikaTech Partner Program
        </p>
        <h1 id="partner-title" className="max-w-[12ch] text-[clamp(2.5rem,6vw,5.375rem)] leading-[1.02] font-extrabold tracking-[-0.065em] text-balance">
          Smart homes, built together
        </h1>
        <p className="mt-4 max-w-[48ch] text-base leading-relaxed text-[#526070] sm:mt-5 sm:text-lg">
          For builders, developers, and system integrators planning smart home installations across one site or an entire portfolio.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 sm:mt-7">
          <Link href={partnerInquiry} className={primaryAction}>
            Discuss a project <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <a href="#partner-process" className="inline-flex min-h-12 items-center gap-2 rounded-sm text-sm font-bold text-[#315e9c] hover:underline">
            How it works <ArrowDown size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
      <div className="relative aspect-[16/10] min-w-0 overflow-hidden rounded-2xl bg-[#e5edf7] sm:rounded-[1.75rem] lg:aspect-[5/4]">
        <Image
          src="/partner-program-project-planning.webp"
          alt="An architect and a smart-home integrator review a floor plan and a switch module together"
          fill
          preload
          sizes="(max-width: 1023px) 92vw, (max-width: 1350px) 48vw, 610px"
          className="object-cover object-[center_56%]"
        />
      </div>
    </section>
  );
}

export default function PartnerProgramPage() {
  return (
    <PublicSitePage wide compactIntro pageIntro={<PartnerIntro />}>
      <section aria-labelledby="partner-benefits" className="border-t border-[#e3e1dc] pt-[clamp(2.25rem,5vw,4rem)]">
        <h2 id="partner-benefits" className="text-[clamp(1.75rem,4vw,3rem)] leading-tight font-extrabold tracking-[-0.045em]">
          What partnership offers
        </h2>
        <div className="mt-5 grid gap-3 sm:mt-6 sm:grid-cols-2 sm:gap-4">
          {benefits.map(({ icon: Icon, title, description }) => (
            <article key={title} className="flex min-w-0 items-start gap-3 rounded-2xl border border-[#e3e1dc] bg-white p-4 sm:gap-4 sm:p-6">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#edf2f8] text-[#315e9c]">
                <Icon size={20} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-bold leading-snug">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#526070]">{description}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section id="partner-process" aria-labelledby="partner-process-title" className="mt-[clamp(2.75rem,7vw,6rem)] scroll-mt-5 rounded-2xl bg-[#edf2f8] p-[clamp(1.125rem,4vw,2.75rem)] sm:rounded-[1.75rem]">
        <h2 id="partner-process-title" className="text-[clamp(1.75rem,4vw,3rem)] leading-tight font-extrabold tracking-[-0.045em]">
          How it works
        </h2>
        <ol className="mt-4 divide-y divide-[#cbd8e7] md:mt-7 md:grid md:grid-cols-3 md:gap-5 md:divide-y-0">
          {steps.map(({ title, description }, index) => (
            <li key={title} className="flex min-w-0 items-start gap-3 py-4 md:flex-col md:gap-3 md:border-t md:border-[#cbd8e7]">
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-white text-sm font-bold text-[#315e9c]">
                {index + 1}
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-bold leading-snug">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#526070]">{description}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#cbd8e7] pt-5">
          <Link href={partnerInquiry} className={primaryAction}>
            Start a partner inquiry <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link href="/contact-sales?category=retrofit" className="inline-flex min-h-12 items-center gap-2 rounded-sm text-sm font-bold text-[#315e9c] hover:underline">
            Ask about a retrofit <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </PublicSitePage>
  );
}
