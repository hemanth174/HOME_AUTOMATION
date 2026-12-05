import { isNativeNotificationClient, markNotificationShown, notificationShownRecently, showBrowserNotification } from '@/lib/browserNotifications';

const validMeetingPath = /^\/meeting\/[A-Za-z0-9_-]{8,80}$/;

export async function showMeetingSystemNotification({ title, body, tag, url }) {
  if (typeof window === 'undefined' || !url) return false;
  let target;
  try { target = new URL(url, window.location.origin); } catch { return false; }
  if (target.origin !== window.location.origin || !validMeetingPath.test(target.pathname)) return false;
  if (tag && notificationShownRecently(tag)) return false;

  const desktop = window.vikatechDesktop;
  if (desktop?.showMeetingNotification) {
    const shown = await desktop.showMeetingNotification({ title, body, tag, url: target.href }).catch(() => false);
    if (shown) {
      if (tag) markNotificationShown(tag);
      return true;
    }
  }

  if (isNativeNotificationClient()) {
    return showBrowserNotification({ title, body, tag, url: target.href, silent: true });
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  return showBrowserNotification({ title, body, tag, url: target.href, silent: true });
}
