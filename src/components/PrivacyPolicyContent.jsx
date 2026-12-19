import PublicLegalPage from '@/components/PublicLegalPage';

const sections = [
  {
    title: '1. Information handled by VikaTech',
    description: 'To provide the service, VikaTech processes your account identifier and email, the names and identifiers of your connected boards and devices, device on/off state, and the commands and timestamps needed to operate the system. If you use schedules, presets, or other dashboard features, the information needed for those features is also stored.'
  },
  {
    title: '2. Google Home account linking',
    description: 'If you link VikaTech Lighting with Google Home, VikaTech sends Google the device identifiers, names, supported device types, and on/off states needed to show and control your devices. Google sends an OAuth access token with smart home requests so VikaTech can identify your account. Google processes this information under its own privacy terms. You can unlink VikaTech from Google Home at any time.'
  },
  {
    title: '3. How we use and store information',
    description: 'We use this information to authenticate you, display device state, deliver your commands to connected hardware, keep dashboard data in sync, and troubleshoot service failures. VikaTech uses Supabase for authentication and data services and Vercel for website hosting. We retain information while it is needed to provide the service or meet operational requirements. You can remove connected devices or request account data deletion through the VikaTech support channels.'
  },
  {
    title: '4. Security and browser storage',
    description: 'VikaTech uses HTTPS for network connections and Supabase authentication for account access. The web app may store session and interface preferences in your browser so you can remain signed in and keep your selected settings. Do not share your password or account tokens with anyone.'
  },
  {
    title: '5. Your choices',
    description: 'You can unlink VikaTech in Google Home, which stops Google Home from using the linked account to control your devices. You can also remove devices from your VikaTech account. For questions about your information or to request account deletion, contact the VikaTech team through the website.'
  },
  {
    title: '6. Policy updates',
    description: 'We may update this policy when VikaTech features or data practices change. The latest version will be published on this page with its updated date.'
  }
];

export default function PrivacyPolicyContent() {
  return (
    <PublicLegalPage
      title="Privacy Policy"
      intro="How VikaTech handles account, device, and Google Home linking information."
      sections={sections}
      relatedHref="/terms-of-service"
      relatedLabel="Terms and Conditions"
    />
  );
}
