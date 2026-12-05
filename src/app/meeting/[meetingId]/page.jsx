import MeetingPageClient from './MeetingPageClient';

export default async function MeetingPage({ params }) {
  const { meetingId } = await params;
  return <MeetingPageClient meetingId={meetingId} />;
}
