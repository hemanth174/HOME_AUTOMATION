export function meetingInviteTopic(userId) {
  return `vikatech-meeting-invite:${userId}`;
}

export function meetingEventsTopic(meetingId) {
  return `vikatech-meeting-events:${meetingId}`;
}

export function meetingRtcTopic(meetingId) {
  return `vikatech-meeting-room:${meetingId}`;
}

export function createMeetingUrl(meeting, origin) {
  const base = origin || (typeof window !== 'undefined' ? window.location.origin : '');
  return new URL(`/meeting/${encodeURIComponent(meeting.id)}`, base).toString();
}

