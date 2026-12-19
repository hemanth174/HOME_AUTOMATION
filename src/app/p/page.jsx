import PrivacyPolicyContent from '@/components/PrivacyPolicyContent';

export const metadata = {
  title: 'Privacy Policy',
  description: 'VikaTech privacy policy for smart home accounts, devices, and Google Home linking.',
  alternates: { canonical: '/privacy-policy' },
};

export default function ShortPrivacyPolicyPage() {
  return <PrivacyPolicyContent />;
}
