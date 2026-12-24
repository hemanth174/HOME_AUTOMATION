'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { ACTIVE_PAGE_SURFACE_CLASSES } from '@/lib/activePageSurface';
import NotificationEngine from './NotificationEngine';
import UserSyncListener from './UserSyncListener';
import GlobalToast from './GlobalToast';
import LocalModeBanner from './LocalModeBanner';
import AccessForbidden from './AccessForbidden';
import Navbar from './Navbar';
import ProductAssistant from './ProductAssistant';
import DashboardTools from './DashboardTools';
import DashboardGuidance from './DashboardGuidance';
import IncomingMeetingInviteListener from '@/app/admin/IncomingMeetingInviteListener';
import useLocalConnection from '@/hooks/useLocalConnection';
import { checkInternet } from '@/lib/netCheck';
import { isAdminEmail } from '@/lib/adminEmails';
import { hasAdminPermission } from '@/lib/adminPermissions';
import { registerCurrentDevice } from '@/lib/deviceSession';
import {
  isNativeOAuthCallbackUrl,
  isNativeShell,
  NATIVE_OAUTH_CALLBACK_EVENT,
  NATIVE_OAUTH_CALLBACK_STORAGE_KEY,
} from '@/lib/nativeOAuth';

const OAUTH_FLAG_KEY = 'vt_oauth_started';
const LOCAL_FALLBACK_KEY = 'vt_local_fallback';
const LOCAL_FALLBACK_AT_KEY = 'vt_local_fallback_at';
// Moving between pages reuses a check this recent instead of repeating it.
const ACCESS_RECHECK_MS = 60_000;
const SESSION_HEARTBEAT_MS = 120_000;
const FOCUS_HEARTBEAT_MS = 30_000;

function consumeOAuthFlag() {
  try {
    const started = sessionStorage.getItem(OAUTH_FLAG_KEY) === '1';
    if (started) sessionStorage.removeItem(OAUTH_FLAG_KEY);
    return started;
  } catch {
    return false;
  }
}

export default function MainLayoutWrapper({ children, className = "" }) {
  const pathname = usePathname();
  const router = useRouter();
  const cleanPath = (pathname || '').split('?')[0].split('#')[0].toLowerCase().replace(/\/$/, '') || '/';
  const VALID_ROUTES = ['/', '/local', '/login', '/pending', '/device-pending', '/denied', '/presets', '/boards', '/schedules', '/alarms', '/analytics', '/logs', '/trash', '/support', '/feedback', '/profile', '/settings', '/faq', '/terms', '/privacy-policy', '/p', '/terms-of-service', '/partner-program', '/contact-sales', '/admin'];
  const PUBLIC_ROUTES = ['/faq', '/terms', '/privacy-policy', '/p', '/terms-of-service', '/partner-program', '/contact-sales'];
  const isTrackPage = cleanPath.startsWith('/track/');
  const isMeetingPage = /^\/meeting\/[a-z0-9_-]{8,80}$/.test(cleanPath);
  const isAdminDeviceRoute = cleanPath.startsWith('/admin/devices/') && cleanPath.endsWith('/update') && cleanPath.split('/').length === 5;
  const isPublicPage = PUBLIC_ROUTES.includes(cleanPath) || isTrackPage;
  const is404Page = !VALID_ROUTES.includes(cleanPath) && !isTrackPage && !isAdminDeviceRoute && !isMeetingPage;
  const isLoginPage = cleanPath === '/login';
  const isPendingPage = cleanPath === '/pending';
  const isDevicePendingPage = cleanPath === '/device-pending';
  const isDeniedPage = cleanPath === '/denied';
  const [user, setUser] = useState(null);
  const [access, setAccess] = useState('checking');
  const [deviceAccess, setDeviceAccess] = useState('checking');
  const [canReceiveMeetingInvites, setCanReceiveMeetingInvites] = useState(false);
  const [accessPath, setAccessPath] = useState(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [authNonce, setAuthNonce] = useState(0);
  const userRef = useRef(null);
  const approvedUserRef = useRef(null);
  const accessCheckedAtRef = useRef(0);
  const [isClientOnline, setIsClientOnline] = useState(true); // Always true initially to match SSR
  // False until a real probe succeeds. Without this, the /local auto-return
  // timer starts during the initial "assume online" state and bounces the
  // user between /local and / while the ESP32 is still connecting.
  const [onlineConfirmed, setOnlineConfirmed] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const { isLocalConnected, localUrl, isProbing } = useLocalConnection();

  // OAuth providers leave the app to complete sign-in in the system browser.
  // Forward the deep-link result back to the login page, including when Android
  // launches a fresh activity instead of returning to the existing screen.
  useEffect(() => {
    if (!isNativeShell()) return undefined;
    const appPlugin = window.Capacitor?.Plugins?.App;
    if (!appPlugin?.addListener) return undefined;

    let active = true;
    let listener;
    const forwardCallback = ({ url }) => {
      if (!active || typeof url !== 'string') return;
      if (isNativeOAuthCallbackUrl(url)) {
        const callback = { url };
        try {
          sessionStorage.setItem(NATIVE_OAUTH_CALLBACK_STORAGE_KEY, callback.url);
        } catch {}
        window.dispatchEvent(new CustomEvent(NATIVE_OAUTH_CALLBACK_EVENT, { detail: callback }));
        if (cleanPath !== '/login') window.location.replace('/login');
        return;
      }

      const meetingLink = /^com\.vikatech\.smarthome:\/\/meeting\/([A-Za-z0-9_-]{8,80})$/i.exec(url);
      if (meetingLink) {
        const meetingPath = `/meeting/${meetingLink[1]}`;
        if (window.location.pathname !== meetingPath) window.location.replace(meetingPath);
      }
    };

    const registerCallback = async () => {
      try {
        listener = await appPlugin.addListener('appUrlOpen', forwardCallback);
        const launch = await appPlugin.getLaunchUrl?.();
        if (active && launch?.url) forwardCallback(launch);
      } catch {}
    };
    void registerCallback();

    return () => {
      active = false;
      listener?.remove?.();
    };
  }, [cleanPath]);

  const requiresApproval =
    !isLoginPage &&
    !isPendingPage &&
    !isDevicePendingPage &&
    !isDeniedPage &&
    !isPublicPage &&
    !is404Page &&
    cleanPath !== '/admin' &&
    !isAdminDeviceRoute &&
    cleanPath !== '/local';

  const fullWidthPage = isLoginPage || isPendingPage || isDevicePendingPage || isDeniedPage || cleanPath === '/admin' || cleanPath === '/feedback' || isAdminDeviceRoute || isMeetingPage || is404Page || isPublicPage || (!user && cleanPath === '/');
  const accessReady =
    sessionReady &&
    (accessPath === cleanPath ||
      (requiresApproval &&
        user?.id &&
        approvedUserRef.current === user.id &&
        access === 'approved'));

  useEffect(() => {
    const syncSidebar = (event) => {
      setSidebarExpanded(Boolean(event.detail?.expanded));
    };

    setSidebarExpanded(
      localStorage.getItem('vikatech_sidebar_pinned') === 'true',
    );
    window.addEventListener('vikatech-sidebar-change', syncSidebar);
    return () => window.removeEventListener('vikatech-sidebar-change', syncSidebar);
  }, []);

  // Real connectivity monitor.
  //
  // CRITICAL: navigator.onLine / the browser "online" event only mean a
  // network INTERFACE is attached. Connecting the phone to the ESP32
  // SoftAP (HOME-AUTO-LEADER) fires "online" even with ZERO internet,
  // which used to wrongly flip the app online and navigate users away
  // from /local. Every decision below goes through checkInternet(),
  // which verifies actual reachability before acting.
  useEffect(() => {
    // Admin and public tracking pages are cloud-only views. Do not run the
    // local-mode connectivity probe here; its timeout intentionally appears
    // as a cancelled generate_204 request in browser DevTools.
    if (cleanPath === '/admin' || isAdminDeviceRoute || isMeetingPage || isPendingPage || isDeniedPage || isTrackPage) {
      setIsClientOnline(true);
      return undefined;
    }
    let cancelled = false;
    let navTimer = null;
    let pollTimer = null;
    let offlineTimer = null;

    const evaluate = async (force = false) => {
      const up = await checkInternet(force);
      if (cancelled) return;
      if (up) {
        clearTimeout(offlineTimer);
        offlineTimer = null;
        setIsClientOnline(true);
        setOnlineConfirmed(true);
        return;
      }
      if (offlineTimer) return;
      // Mobile browsers resume before Wi-Fi/data is ready, so a single failed
      // probe must not switch the app to /local. Confirm with a second forced
      // probe after a short grace period.
      offlineTimer = setTimeout(async () => {
        offlineTimer = null;
        const stillDown = !(await checkInternet(true));
        if (!cancelled && stillDown) {
          setOnlineConfirmed(false);
          setIsClientOnline(false);
        }
      }, 8000);
    };

    evaluate(true);

    // Connectivity transition events only TRIGGER a verified re-check -
    // they never set state directly (the SoftAP "online" trap).
    const recheckSoon = () => {
      clearTimeout(navTimer);
      navTimer = setTimeout(() => evaluate(true), 500);
    };
    window.addEventListener('online', recheckSoon);
    window.addEventListener('offline', recheckSoon);
    window.addEventListener('focus', recheckSoon);
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(navTimer);
      // Give the radio a moment to reconnect after the screen wakes.
      navTimer = setTimeout(() => evaluate(true), 1200);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Slow background beat catches silent ISP drops/restore.
    pollTimer = setInterval(() => evaluate(false), 30000);

    return () => {
      cancelled = true;
      clearTimeout(navTimer);
      clearTimeout(offlineTimer);
      clearInterval(pollTimer);
      window.removeEventListener('online', recheckSoon);
      window.removeEventListener('offline', recheckSoon);
      window.removeEventListener('focus', recheckSoon);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [cleanPath, isDeniedPage, isMeetingPage, router]);

  // Offline device control runs inside the cached VikaTech web app at /local.
  // Use a real document navigation here (not Next.js client routing) so the
  // service worker can serve the cached /local app shell while cloud hosting
  // is unreachable. The page then sends relay commands directly to the ESP32.
  useEffect(() => {
    if (!isClientOnline && cleanPath !== '/local' && typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(LOCAL_FALLBACK_KEY, '1');
        sessionStorage.setItem(LOCAL_FALLBACK_AT_KEY, String(Date.now()));
      } catch {}
      window.location.replace('/local');
    }
  }, [isLocalConnected, isClientOnline, cleanPath]);

  // If /local was entered automatically and the internet comes back while the
  // ESP32 is not reachable, return to the cloud dashboard instead of leaving
  // the user stranded on the offline page.
  useEffect(() => {
    // Only act after a real probe confirmed internet. The initial state is
    // "online" for SSR hydration, which previously caused a reload loop.
    if (
      cleanPath !== '/local' ||
      !isClientOnline ||
      !onlineConfirmed ||
      isProbing
    ) {
      return undefined;
    }
    let wasOfflineFallback = false;
    let fallbackAt = 0;
    try {
      wasOfflineFallback = sessionStorage.getItem(LOCAL_FALLBACK_KEY) === '1';
      fallbackAt = Number(sessionStorage.getItem(LOCAL_FALLBACK_AT_KEY) || 0);
    } catch {}
    if (!wasOfflineFallback) return undefined;
    // Do not bounce straight back after an automatic fallback. This gives the
    // local connection time to establish on slow SoftAP handshakes.
    if (fallbackAt && Date.now() - fallbackAt < 60000) return undefined;
    if (isLocalConnected) {
      try {
        sessionStorage.removeItem(LOCAL_FALLBACK_KEY);
        sessionStorage.removeItem(LOCAL_FALLBACK_AT_KEY);
      } catch {}
      return undefined;
    }
    // Give the ESP32 probe (up to ~5.5s) and the local page time to settle
    // before deciding the board is unreachable.
    const timer = setTimeout(() => {
      try {
        sessionStorage.removeItem(LOCAL_FALLBACK_KEY);
        sessionStorage.removeItem(LOCAL_FALLBACK_AT_KEY);
      } catch {}
      window.location.replace('/');
    }, 15000);
    return () => clearTimeout(timer);
  }, [cleanPath, isClientOnline, onlineConfirmed, isLocalConnected, isProbing]);

  // Disable console logs in production mode
  useEffect(() => {
    if (typeof window !== 'undefined' && process.env.NODE_ENV === 'production') {
      console.log = () => {};
      console.info = () => {};
      console.debug = () => {};
    }
  }, []);

  // Clear authentication tokens from URL
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash;
      if (hash.includes('access_token') || hash.includes('refresh_token') || hash.includes('error=')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  }, [pathname]);

  // Access gate: first visits and account changes wait for approval. When an
  // already-approved user changes protected routes, keep the shared app visible
  // while the current session and device approval are refreshed in the background.
  useEffect(() => {
    let active = true;

    if (cleanPath === '/local') {
      setSessionReady(true);
      return undefined;
    }

    const hasCachedApproval = Boolean(
      requiresApproval &&
      userRef.current?.id &&
      approvedUserRef.current === userRef.current.id,
    );

    if (requiresApproval && !hasCachedApproval) {
      setSessionReady(false);
      setDeviceAccess('checking');
    }

    const verifyDevice = async () => {
      const result = await registerCurrentDevice().catch(() => null);
      if (!active || !result?.response) return true;

      if (result.response.status === 401) {
        approvedUserRef.current = null;
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        return false;
      }
      if (result.payload?.status === 'revoked') {
        approvedUserRef.current = null;
        setDeviceAccess('revoked');
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        if (active) router.replace('/login');
        return false;
      }
      if (result.payload?.status === 'pending') {
        approvedUserRef.current = null;
        setDeviceAccess('pending');
        setAccess('device-pending');
        setAccessPath(cleanPath);
        setSessionReady(true);
        if (active && cleanPath !== '/device-pending') router.replace('/device-pending');
        return false;
      }
      if (result.response.status === 503 && result.payload?.code === 'DEVICE_SESSIONS_NOT_CONFIGURED') {
        // The migration is optional during rollout. Keep existing users online
        // until the table is installed, while Settings explains the next step.
        setDeviceAccess('unavailable');
        return true;
      }
      if (!result.response.ok) {
        setDeviceAccess('unavailable');
        return true;
      }
      setDeviceAccess('approved');
      return true;
    };

    const checkAccess = async () => {
      let session = null;
      try {
        const { data } = await supabase.auth.getSession();
        session = data.session;
      } catch {
        session = null;
      }
      if (!active) return;

      const currentUser = session?.user || null;
      if (approvedUserRef.current && approvedUserRef.current !== currentUser?.id) {
        approvedUserRef.current = null;
        setSessionReady(false);
        setDeviceAccess(currentUser ? 'checking' : 'guest');
        setAccess(currentUser ? 'checking' : 'guest');
      }
      userRef.current = currentUser;
      setUser((previous) => (previous?.id === currentUser?.id ? previous : currentUser));

      if (!currentUser) {
        approvedUserRef.current = null;
        setDeviceAccess('guest');
        setAccess('guest');
        setAccessPath(cleanPath);
        setSessionReady(true);
        if (
          !isLoginPage &&
          !isPendingPage &&
          !isDeniedPage &&
          !isPublicPage &&
          !is404Page &&
          cleanPath !== '/' &&
          cleanPath !== '/admin' &&
          !isAdminDeviceRoute &&
          navigator.onLine
        ) {
          router.replace('/login');
        }
        return;
      }

      if (!requiresApproval) {
        setDeviceAccess('approved');
        setAccess('approved');
        setAccessPath(cleanPath);
        setSessionReady(true);
        return;
      }

      if (approvedUserRef.current === currentUser.id &&
          Date.now() - accessCheckedAtRef.current < ACCESS_RECHECK_MS) {
        setAccess('approved');
        setAccessPath(cleanPath);
        setSessionReady(true);
        return;
      }

      if (isAdminEmail(currentUser.email)) {
        const deviceApproved = await verifyDevice();
        if (!active || !deviceApproved) return;
        accessCheckedAtRef.current = Date.now();
        approvedUserRef.current = currentUser.id;
        setAccess('approved');
        setAccessPath(cleanPath);
        setSessionReady(true);
        return;
      }

      const oauthReturn = cleanPath === '/' ? consumeOAuthFlag() : false;

      try {
        const response = await fetch('/api/account/status', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!active) return;

        if (response.status === 401) {
          approvedUserRef.current = null;
          try {
            await supabase.auth.signOut({ scope: 'local' });
          } catch {}
          if (!active) return;
          setUser(null);
          setAccess('guest');
          setAccessPath(cleanPath);
          setSessionReady(true);
          router.replace('/login');
          return;
        }

        if (!response.ok) throw new Error('Could not verify account access');

        const payload = await response.json();
        const approval = payload.approval || {};
        const rejected = approval.account_status === 'rejected' || approval.account_status === 'revoked';
        const approved =
          approval.account_status === 'approved' &&
          Boolean(approval.admin_one_approved_at) &&
          Boolean(approval.admin_two_approved_at);

        if (approved || payload.staff_access === true) {
          const deviceApproved = await verifyDevice();
          if (!active || !deviceApproved) return;
          accessCheckedAtRef.current = Date.now();
          approvedUserRef.current = currentUser.id;
          setAccess('approved');
        } else if (rejected) {
          approvedUserRef.current = null;
          setAccess('denied');
          router.replace('/denied');
        } else if (oauthReturn) {
          approvedUserRef.current = null;
          setAccess('redirecting');
          router.replace('/pending');
        } else {
          approvedUserRef.current = null;
          setAccess('pending');
        }
        setAccessPath(cleanPath);
        setSessionReady(true);
      } catch {
        if (!active) return;
        // Fail closed: an unverifiable account never gets the dashboard.
        approvedUserRef.current = null;
        setAccess('pending');
        setAccessPath(cleanPath);
        setSessionReady(true);
      }
    };

    checkAccess();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        userRef.current = null;
        approvedUserRef.current = null;
        setUser(null);
        setDeviceAccess('guest');
        setAccess('guest');
        setAccessPath(cleanPath);
        setSessionReady(true);
        setAuthNonce((value) => value + 1);
        if (
          !isLoginPage &&
          !isPendingPage &&
          !isDeniedPage &&
          !isPublicPage &&
          cleanPath !== '/' &&
          cleanPath !== '/local' &&
          cleanPath !== '/admin' &&
          !isAdminDeviceRoute
        ) {
          router.replace('/login');
        }
      } else if (event === 'SIGNED_IN') {
        const nextUser = session?.user || null;
        const sameUser = Boolean(nextUser && userRef.current?.id === nextUser.id);
        userRef.current = nextUser;
        setUser((previous) => (previous?.id === nextUser?.id ? previous : nextUser));
        if (!sameUser) {
          approvedUserRef.current = null;
          setAccess('checking');
          setAccessPath(null);
          setAuthNonce((value) => value + 1);
        }
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [
    cleanPath,
    isLoginPage,
    isPendingPage,
    isDeniedPage,
    isPublicPage,
    is404Page,
    isAdminDeviceRoute,
    requiresApproval,
    authNonce,
    router,
  ]);

  useEffect(() => {
    let active = true;
    setCanReceiveMeetingInvites(false);
    if (!user?.id) return () => { active = false; };

    const checkMeetingPermission = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!active || session?.user?.id !== user.id) return;
        const response = await fetch('/api/admin/role', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        });
        if (!active || !response.ok) return;
        const result = await response.json();
        setCanReceiveMeetingInvites(hasAdminPermission(result.role, result.permissions, 'meetings'));
      } catch {}
    };

    void checkMeetingPermission();
    return () => { active = false; };
  }, [user?.email, user?.id]);

  useEffect(() => {
    if (!user || deviceAccess !== 'approved' || !requiresApproval) return undefined;
    let active = true;
    let lastHeartbeatAt = Date.now();
    const heartbeat = async () => {
      if (document.visibilityState !== 'visible') return;
      lastHeartbeatAt = Date.now();
      const result = await registerCurrentDevice().catch(() => null);
      if (!active || !result?.response) return;
      if (result.payload?.status === 'revoked') {
        approvedUserRef.current = null;
        setDeviceAccess('revoked');
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        if (active) router.replace('/login');
      } else if (result.payload?.status === 'pending') {
        approvedUserRef.current = null;
        setDeviceAccess('pending');
        setAccess('device-pending');
        router.replace('/device-pending');
      }
    };
    const onFocus = () => {
      if (Date.now() - lastHeartbeatAt >= FOCUS_HEARTBEAT_MS) void heartbeat();
    };
    const interval = window.setInterval(heartbeat, SESSION_HEARTBEAT_MS);
    window.addEventListener('focus', onFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [deviceAccess, requiresApproval, router, user]);

  // Keep protected routes behind approval while allowing the public landing
  // page to start its intro as the access check runs in the background.
  if (
    requiresApproval &&
    cleanPath !== '/' &&
    (typeof window === 'undefined' || !accessReady || access === 'device-pending')
  ) {
    return <div className="min-h-screen bg-background lg:bg-(--sidebar-active-bg)" aria-busy="true" />;
  }
  if (requiresApproval && access === 'pending') {
    return <AccessForbidden email={user?.email} />;
  }
  if (requiresApproval && (access === 'denied' || access === 'redirecting')) {
    return <div className="min-h-screen bg-background lg:bg-(--sidebar-active-bg)" aria-busy="true" />;
  }
  if (requiresApproval && access === 'guest' && cleanPath !== '/') {
    return <div className="min-h-screen bg-background lg:bg-(--sidebar-active-bg)" aria-busy="true" />;
  }
  if (!user && !isLoginPage && !isPendingPage && !isDeniedPage && !isPublicPage && !is404Page && cleanPath !== '/' && cleanPath !== '/local' && isClientOnline && !isLocalConnected) {
    return <div className="min-h-screen bg-background lg:bg-(--sidebar-active-bg)" aria-busy="true" />;
  }

  return (
    <div
      className={`${fullWidthPage ? "w-full min-h-screen" : "desktop-shell-content w-full min-h-screen bg-(--bg) lg:bg-(--sidebar-active-bg) pb-20 md:pb-8"} ${className}`}
      style={fullWidthPage ? undefined : { '--desktop-sidebar-width': sidebarExpanded ? '270px' : '72px' }}
    >
      {!fullWidthPage && <Navbar />}
      <div className={fullWidthPage ? undefined : ACTIVE_PAGE_SURFACE_CLASSES}>
        {!fullWidthPage && cleanPath !== '/local' && (
          <LocalModeBanner
            isClientOnline={isClientOnline}
            isLocalConnected={isLocalConnected}
            localUrl={localUrl}
          />
        )}
        {children}
        {(isPublicPage || isLoginPage || (cleanPath === '/' && !user)) && <ProductAssistant />}
        {canReceiveMeetingInvites && user && <IncomingMeetingInviteListener
          user={{ id: user.id, email: user.email || '', user_metadata: user.user_metadata }}
          onAccept={(meeting) => window.dispatchEvent(new CustomEvent('vikatech-meeting-accepted', { detail: meeting }))}
        />}
        {!fullWidthPage && cleanPath !== '/local' && user && <DashboardTools userId={user.id} />}
        {!fullWidthPage && cleanPath === '/' && user && <DashboardGuidance userId={user.id} pathname={cleanPath} />}
        {!fullWidthPage && <NotificationEngine user={user} />}
        {!fullWidthPage && <UserSyncListener userId={user?.id} />}
        <GlobalToast />
      </div>
    </div>
  );
}
