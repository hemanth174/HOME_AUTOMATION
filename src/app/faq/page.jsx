import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import PublicSitePage from '@/components/PublicSitePage';

export const metadata = {
  title: 'Frequently Asked Questions',
  description: 'Find answers about VikaTech installation, local control, automations, and hardware inquiries.',
  alternates: { canonical: '/faq' },
};

const questions = [
  {
    question: 'Can I still use my wall switches?',
    answer: 'Yes. With a compatible VikaTech installation, you can use the physical switch or the app to control the same light. The system uses current sensing to update the device state in the app.',
  },
  {
    question: 'Will my devices work if the internet goes down?',
    answer: 'Compatible devices can be controlled in Local Mode while your phone or computer and the controller are on the same local network. Remote access and cloud features require an internet connection.',
  },
  {
    question: 'What does the Bulb Error badge mean?',
    answer: 'VikaTech shows this warning when it expects a light to be on but detects no current. The reading alone cannot identify the cause. If the warning persists, have the fixture checked by a qualified electrician.',
  },
  {
    question: 'How do I set up schedules and alarms?',
    answer: 'Open Schedules in the app for recurring device actions, or Alarms for a one-time wake routine. Choose the devices and time, then save the routine.',
  },
  {
    question: 'What can I control with my voice?',
    answer: 'Use the microphone control in the app for supported commands such as “turn on the living room light” or “turn off the fan.” Use the device name shown on your dashboard.',
  },
  {
    question: 'How do I request hardware or installation?',
    answer: 'Open Contact sales and choose the project type that fits your space. You can review the form before signing in. Once your request is submitted, you’ll receive a tracking link.',
  },
];

export default function FAQPage() {
  return (
    <PublicSitePage
      label="Support"
      title="Frequently asked questions"
      intro="Answers about VikaTech hardware, local control, and everyday automations."
    >
      <div className="public-disclosure-list">
        {questions.map(({ question, answer }) => (
          <details className="public-disclosure" key={question}>
            <summary>{question}<ChevronDown size={20} aria-hidden="true" /></summary>
            <p>{answer}</p>
          </details>
        ))}
      </div>
      <p className="public-site-next">Have a question about your installation? <Link href="/contact-sales">Contact sales</Link></p>
    </PublicSitePage>
  );
}
