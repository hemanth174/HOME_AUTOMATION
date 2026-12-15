'use client';

import InfoPageShell from '@/components/InfoPageShell';

const sections = [
  {
    title: '1. Information handled by VikaTech',
    icon: 'database',
    description: 'To provide the service, VikaTech processes your account identifier and email, the names and identifiers of your connected boards and devices, device on/off state, and the commands and timestamps needed to operate the system. If you use schedules, presets, or other dashboard features, the information needed for those features is also stored.'
  },
  {
    title: '2. Google Home account linking',
    icon: 'insights',
    description: 'If you link VikaTech Lighting with Google Home, VikaTech sends Google the device identifiers, names, supported device types, and on/off states needed to show and control your devices. Google sends an OAuth access token with smart home requests so VikaTech can identify your account. Google processes this information under its own privacy terms. You can unlink VikaTech from Google Home at any time.'
  },
  {
    title: '3. How we use and store information',
    icon: 'lock',
    description: 'We use this information to authenticate you, display device state, deliver your commands to connected hardware, keep dashboard data in sync, and troubleshoot service failures. VikaTech uses Supabase for authentication and data services and Vercel for website hosting. We retain information while it is needed to provide the service or meet operational requirements. You can remove connected devices or request account data deletion through the VikaTech support channels.'
  },
  {
    title: '4. Security and browser storage',
    icon: 'cookie',
    description: 'VikaTech uses HTTPS for network connections and Supabase authentication for account access. The web app may store session and interface preferences in your browser so you can remain signed in and keep your selected settings. Do not share your password or account tokens with anyone.'
  },
  {
    title: '5. Your choices',
    icon: 'manage_accounts',
    description: 'You can unlink VikaTech in Google Home, which stops Google Home from using the linked account to control your devices. You can also remove devices from your VikaTech account. For questions about your information or to request account deletion, contact the VikaTech team through the website.'
  },
  {
    title: '6. Policy updates',
    icon: 'update',
    description: 'We may update this policy when VikaTech features or data practices change. The latest version will be published on this page with its updated date.'
  }
];

export default function PrivacyPolicyContent() {
  return (
    <InfoPageShell
      badge="Legal"
      title="Privacy Policy"
      subtitle="How VikaTech handles account, device, and Google Home linking information."
      showSubscription={false}
      footerName="VikaTech"
      footerTagline="Smart home automation."
      footerCopyright="All rights reserved."
    >
      <div className="max-w-3xl mx-auto flex flex-col gap-4">
        {sections.map((sec, index) => (
          <article key={index} className="p-6 md:p-7 bg-lp-surface-low border border-lp-outline-variant hover:border-lp-primary-container/35 transition-all rounded-xl flex gap-4 items-start">
            <span className="material-symbols-outlined text-lp-primary-container text-2xl mt-0.5 shrink-0">{sec.icon}</span>
            <div>
              <h3 className="font-label-caps text-sm font-bold text-white uppercase tracking-wider mb-2">{sec.title}</h3>
              <p className="text-xs font-body-md text-lp-on-surface-variant leading-relaxed">{sec.description}</p>
            </div>
          </article>
        ))}
      </div>
    </InfoPageShell>
  );
}
