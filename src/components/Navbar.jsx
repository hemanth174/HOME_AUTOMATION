"use client";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { isBoardOnline } from "@/lib/boardPresence";
import { useState, useEffect, useRef } from "react";
import ThemeToggle from "./ThemeToggle";
import {
  LayoutGrid,
  SlidersHorizontal,
  Cpu,
  CalendarDays,
  AlarmClock,
  ChevronDown,
  TrendingUp,
  History,
  Headset,
  ShieldCheck,
  Moon,
  Sun,
  Bell,
  LogOut,
  Wifi,
  WifiOff,
  Zap,
  Settings,
  Trash2,
  Download,
} from "lucide-react";
import useLocalConnection from "@/hooks/useLocalConnection";
import { checkInternet } from "@/lib/netCheck";
import { hasAdminNavigation } from "@/lib/admin";
import {
  playNotificationTone,
  requestBrowserNotificationPermission,
  unsubscribePushSubscription,
} from "@/lib/browserNotifications";
const READ_ANNOUNCEMENTS_KEY = "vikatech_read_feature_announcements";
import FeatureNotificationBell from "./NavbarNotifications";
import { BoardSignalIcon, WifiSignalIcon } from "./NavbarStatusIcons";
import NavbarMobileMenu from "./NavbarMobileMenu";
import NavbarSidebar from "./NavbarSidebar";
import { markDeviceLoggedOut } from "@/lib/deviceSession";

const normalizeRssi = (value) => {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") {
    return null;
  }
  const rssi = Number(value);
  return Number.isFinite(rssi) && rssi < 0 && rssi >= -120
    ? Math.round(rssi)
    : null;
};

const rssiToPercentage = (rssi) =>
  Math.max(0, Math.min(100, Math.round(((rssi + 90) / 60) * 100)));

const rssiToQuality = (rssi) => {
  if (rssi >= -55) return "Excellent";
  if (rssi >= -67) return "Good";
  if (rssi >= -75) return "Fair";
  return "Weak";
};

const estimateDistanceFromRssi = (rssi) =>
  Math.round(10 ** ((-45 - rssi) / 24) * 10) / 10;

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notificationPermission, setNotificationPermission] =
    useState("default");
  const [announcements, setAnnouncements] = useState([]);
  const [readAnnouncementIds, setReadAnnouncementIds] = useState([]);
  const [showFaqModal, setShowFaqModal] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [currentY, setCurrentY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const sheetContentRef = useRef(null);
  const dragYRef = useRef(0);
  const dragStartYRef = useRef(0);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [showInstallBtn, setShowInstallBtn] = useState(false);
  const [boards, setBoards] = useState([]);
  const [showWifiDropdown, setShowWifiDropdown] = useState(false);
  const [showWifiDropdownMobile, setShowWifiDropdownMobile] = useState(false);
  const wifiDropdownRef = useRef(null);
  const wifiDropdownRefMobile = useRef(null);
  const [isClientOnline, setIsClientOnline] = useState(true);
  const [isCheckingInternet, setIsCheckingInternet] = useState(false);
  const [showWifiNetDropdown, setShowWifiNetDropdown] = useState(false);
  const [showWifiNetDropdownMobile, setShowWifiNetDropdownMobile] =
    useState(false);
  const wifiNetDropdownRef = useRef(null);
  const wifiNetDropdownRefMobile = useRef(null);
  const { isLocalConnected, leaderNode, localUrl, isProbing } =
    useLocalConnection();
  const [showLocalMeshDropdown, setShowLocalMeshDropdown] = useState(false);
  const [showLocalMeshDropdownMobile, setShowLocalMeshDropdownMobile] =
    useState(false);
  const [sidebarLocalHover, setSidebarLocalHover] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const localMeshDropdownRef = useRef(null);
  const localMeshDropdownRefMobile = useRef(null);
  const profileMenuRef = useRef(null);
  useEffect(() => {
    setSidebarPinned(
      localStorage.getItem("vikatech_sidebar_pinned") === "true",
    );
  }, []);
  const toggleSidebarPinned = () => {
    setSidebarPinned((current) => {
      const next = !current;
      localStorage.setItem("vikatech_sidebar_pinned", String(next));
      return next;
    });
  };
  const collapseSidebar = () => {
    setSidebarLocalHover(false);
    setSidebarPinned(false);
    localStorage.setItem("vikatech_sidebar_pinned", "false");
  };
  useEffect(() => {
    const expanded = sidebarPinned;
    document.documentElement.style.setProperty(
      "--desktop-sidebar-width",
      expanded ? "16rem" : "4rem",
    );
    window.dispatchEvent(
      new CustomEvent("vikatech-sidebar-change", { detail: { expanded } }),
    );
  }, [sidebarPinned, sidebarLocalHover]);
  const [offlineToast, setOfflineToast] = useState(null);
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotificationPermission(window.Notification.permission);
    } else {
      setNotificationPermission("unsupported");
    }
  }, []);
  const enableNotifications = async () => {
    const permission = await requestBrowserNotificationPermission();
    setNotificationPermission(permission);
    if (permission === "granted") playNotificationTone();
  };
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem(READ_ANNOUNCEMENTS_KEY) || "[]",
      );
      if (Array.isArray(saved)) setReadAnnouncementIds(saved);
    } catch {}
  }, []);
  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    const loadAnnouncements = async () => {
      const { data, error } = await supabase
        .from("feature_announcements")
        .select("id, title, message, action_url, created_at")
        .order("created_at", { ascending: false })
        .limit(8);
      if (active && !error) setAnnouncements(data || []);
    };
    loadAnnouncements();
    const channel = supabase
      .channel(`navbar-announcements-${Date.now()}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "feature_announcements" },
        ({ new: announcement }) => {
          if (!active) return;
          setAnnouncements((current) =>
            [
              announcement,
              ...current.filter((item) => item.id !== announcement.id),
            ].slice(0, 8),
          );
        },
      );
    channel.subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [user]);
  const unreadAnnouncementCount = announcements.filter(
    (announcement) => !readAnnouncementIds.includes(announcement.id),
  ).length;
  const openNotifications = () => {
    setShowNotifications(true);
    const ids = announcements.map((announcement) => announcement.id);
    setReadAnnouncementIds((current) => {
      const next = [...new Set([...current, ...ids])];
      localStorage.setItem(READ_ANNOUNCEMENTS_KEY, JSON.stringify(next));
      return next;
    });
  };
  const handleOfflineLinkClick = (e, link) => {
    const localOffline = !isClientOnline;
    if (
      (localOffline && link.href !== "/local") ||
      (!localOffline && !isClientOnline && link.href !== "/")
    ) {
      e.preventDefault();
      setOfflineToast(
        `⚠️ ${link.label} is unavailable offline. Dashboard device controls remain available locally.`,
      );
      setTimeout(() => setOfflineToast(null), 3500);
    }
  };
  const [clientNetQuality, setClientNetQuality] = useState({
    percentage: 100,
    bars: 4,
    downlink: null,
    effectiveType: "4g",
    rtt: null,
  });
  const readNetworkQuality = () => {
    if (typeof window === "undefined") return;
    setIsCheckingInternet(true);
    const online = navigator.onLine;
    setIsClientOnline(online);
    if (!online) {
      setIsCheckingInternet(false);
      setClientNetQuality({
        percentage: 0,
        bars: 0,
        downlink: null,
        effectiveType: null,
        rtt: null,
      });
      return;
    }
    checkInternet()
      .then((reallyUp) => {
        if (!reallyUp) {
          setIsClientOnline(false);
          setClientNetQuality((prev) =>
            prev.bars === 0
              ? prev
              : {
                  percentage: 0,
                  bars: 0,
                  downlink: null,
                  effectiveType: null,
                  rtt: null,
                },
          );
        } else {
          setClientNetQuality((prev) =>
            prev.bars === 0
              ? { ...prev, percentage: 100, bars: 4, effectiveType: "4g" }
              : prev,
          );
        }
      })
      .finally(() => setIsCheckingInternet(false));
    const conn =
      navigator.connection ||
      navigator.mozConnection ||
      navigator.webkitConnection;
    if (conn) {
      const dl = conn.downlink ?? null;
      const rtt = conn.rtt ?? null;
      const et = conn.effectiveType || "4g";
      let pct;
      switch (et) {
        case "4g":
          pct = 100;
          break;
        case "3g":
          pct = 60;
          break;
        case "2g":
          pct = 35;
          break;
        case "slow-2g":
          pct = 15;
          break;
        default:
          pct = 100;
          break;
      }
      if (rtt !== null && rtt > 500) pct = Math.max(10, pct - 20);
      const bars = pct > 75 ? 4 : pct > 50 ? 3 : pct > 25 ? 2 : 1;
      setClientNetQuality({
        percentage: pct,
        bars,
        downlink: dl,
        effectiveType: et,
        rtt,
      });
    } else {
      setClientNetQuality({
        percentage: 100,
        bars: 4,
        downlink: null,
        effectiveType: "4g",
        rtt: null,
      });
    }
  };
  useEffect(() => {
    if (pathname === "/admin") return undefined;
    if (typeof window !== "undefined") {
      readNetworkQuality();
      window.addEventListener("online", readNetworkQuality);
      window.addEventListener("offline", readNetworkQuality);
      const conn =
        navigator.connection ||
        navigator.mozConnection ||
        navigator.webkitConnection;
      if (conn) conn.addEventListener("change", readNetworkQuality);
      const interval = setInterval(readNetworkQuality, 3000);
      return () => {
        window.removeEventListener("online", readNetworkQuality);
        window.removeEventListener("offline", readNetworkQuality);
        if (conn) conn.removeEventListener("change", readNetworkQuality);
        clearInterval(interval);
      };
    }
  }, [pathname]);
  const onEspSoftAp =
    isLocalConnected && leaderNode?.stationConnected === false;
  const wifiRouterOnline = isClientOnline && !onEspSoftAp;
  const wifiIconColor = !wifiRouterOnline
    ? "currentColor"
    : clientNetQuality.bars >= 4
      ? "var(--pg-success)"
      : clientNetQuality.bars === 3
        ? "#f59e0b"
        : "var(--pg-error)";
  const wifiIsWeak = wifiRouterOnline && clientNetQuality.bars < 4;
  const wifiIsCritical = wifiRouterOnline && clientNetQuality.bars <= 2;
  const getBoardSignal = (board, online) => {
    if (!online) {
      return {
        percentage: 0,
        rssi: null,
        quality: "Offline",
        distance: null,
        speed: "Offline",
      };
    }
    const rssi = normalizeRssi(
      board?.wifiRssi ??
        board?.wifi_rssi ??
        (board?.board_identifier === leaderNode?.nodeId
          ? leaderNode?.wifiRssi
          : null),
    );
    return {
      percentage: rssi === null ? 100 : rssiToPercentage(rssi),
      rssi,
      quality: rssi === null ? "Online" : rssiToQuality(rssi),
      distance: rssi === null ? null : estimateDistanceFromRssi(rssi),
      speed: "Heartbeat connected",
    };
  };
  const localRssi = normalizeRssi(leaderNode?.wifiRssi);
  const localSignalPercentage =
    localRssi === null
      ? isLocalConnected
        ? 100
        : 0
      : rssiToPercentage(localRssi);
  const localSignalQuality =
    localRssi === null
      ? isLocalConnected
        ? "Connected (RSSI unavailable)"
        : "Offline"
      : rssiToQuality(localRssi);
  const localEstimatedDistance =
    localRssi === null ? null : estimateDistanceFromRssi(localRssi);
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (
        wifiDropdownRef.current &&
        !wifiDropdownRef.current.contains(e.target)
      ) {
        setShowWifiDropdown(false);
      }
      if (
        wifiDropdownRefMobile.current &&
        !wifiDropdownRefMobile.current.contains(e.target)
      ) {
        setShowWifiDropdownMobile(false);
      }
      if (
        localMeshDropdownRef.current &&
        !localMeshDropdownRef.current.contains(e.target)
      ) {
        setShowLocalMeshDropdown(false);
      }
      if (
        localMeshDropdownRefMobile.current &&
        !localMeshDropdownRefMobile.current.contains(e.target)
      ) {
        setShowLocalMeshDropdownMobile(false);
      }
      if (
        wifiNetDropdownRef.current &&
        !wifiNetDropdownRef.current.contains(e.target)
      ) {
        setShowWifiNetDropdown(false);
      }
      if (
        wifiNetDropdownRefMobile.current &&
        !wifiNetDropdownRefMobile.current.contains(e.target)
      ) {
        setShowWifiNetDropdownMobile(false);
      }
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(e.target)
      ) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);
  useEffect(() => {
    if (!user) return;
    const fetchBoards = async () => {
      const { data } = await supabase
        .from("boards")
        .select("id, name, board_identifier, last_seen")
        .eq("user_id", user.id);
      if (data) setBoards(data);
    };
    fetchBoards();
    const channel = supabase
      .channel("navbar-boards-sync")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "boards",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          if (payload.eventType === "UPDATE") {
            setBoards((prev) =>
              prev.map((b) => (b.id === payload.new.id ? payload.new : b)),
            );
          } else if (payload.eventType === "INSERT") {
            setBoards((prev) => [...prev, payload.new]);
          } else if (payload.eventType === "DELETE") {
            setBoards((prev) => prev.filter((b) => b.id !== payload.old.id));
          }
        },
      )
      .subscribe();
    const timer = setInterval(() => {
      fetchBoards();
    }, 5000);
    return () => {
      channel.unsubscribe();
      clearInterval(timer);
    };
  }, [user]);
  const getOverallWifiStatus = () => {
    if (boards.length === 0) return { online: false, percentage: 0 };
    const onlineBoards = boards.filter((b) => isBoardOnline(b.last_seen));
    if (onlineBoards.length === 0) return { online: false, percentage: 0 };
    const lowestSignal = onlineBoards.reduce((acc, b) => {
      const sig = getBoardSignal(b, true);
      return sig.percentage < acc ? sig.percentage : acc;
    }, 100);
    return { online: true, percentage: lowestSignal };
  };
  const overallWifi = getOverallWifiStatus();
  const localBoard = leaderNode?.nodeId
    ? boards.find((board) => board.board_identifier === leaderNode.nodeId)
    : null;
  const esp32HoverSignal = localBoard
    ? getBoardSignal(localBoard, isBoardOnline(localBoard.last_seen))
    : null;
  useEffect(() => {
    let active = true;
    const fetchUser = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (active) {
        setUser(session?.user || null);
      }
    };
    fetchUser();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setUser(session?.user || null);
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);
  useEffect(() => {
    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowInstallBtn(true);
    };
    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setShowInstallBtn(false);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    if (window.matchMedia("(display-mode: standalone)").matches) {
      setShowInstallBtn(false);
    }
    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);
  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    console.log(`PWA installation outcome: ${outcome}`);
    setDeferredPrompt(null);
    setShowInstallBtn(false);
  };
  const handleLogout = async () => {
    await unsubscribePushSubscription();
    await markDeviceLoggedOut().catch(() => {});
    await supabase.auth.signOut({ scope: "local" });
    window.location.href = "/login";
  };
  const cleanPath =
    (pathname || "")
      .split("?")[0]
      .split("#")[0]
      .toLowerCase()
      .replace(/\/$/, "") || "/";
  const VALID_ROUTES = [
    "/",
    "/login",
    "/presets",
    "/boards",
    "/schedules",
    "/alarms",
    "/analytics",
    "/logs",
    "/trash",
    "/support",
    "/profile",
    "/settings",
    "/faq",
    "/terms",
    "/privacy-policy",
    "/terms-of-service",
    "/partner-program",
    "/contact-sales",
    "/local",
    "/admin",
    "/pending",
    "/denied",
  ];
  const PUBLIC_ROUTES = [
    "/privacy-policy",
    "/terms-of-service",
    "/partner-program",
    "/contact-sales",
  ];
  const isTrackPage = cleanPath.startsWith("/track/");
  const is404Page = !VALID_ROUTES.includes(cleanPath) && !isTrackPage;
  const isPublicPage = PUBLIC_ROUTES.includes(cleanPath) || isTrackPage;
  const isLoginPage = cleanPath === "/login";
  const links = [
    { href: "/", label: "Dashboard", icon: LayoutGrid },
    { href: "/boards", label: "Rooms & Devices", icon: Cpu },
    { href: "/local", label: "Local Control", icon: Zap },
    { href: "/presets", label: "Presets", icon: SlidersHorizontal },
    { href: "/schedules", label: "Schedules", icon: CalendarDays },
    { href: "/alarms", label: "Alarms", icon: AlarmClock },
    { href: "/analytics", label: "Energy", icon: TrendingUp },
    { href: "/logs", label: "Activity Logs", icon: History },
  ];
  const manageLinks = [
    { href: "/settings", label: "Settings", icon: Settings },
    { href: "/support", label: "Support", icon: Headset },
    { href: "/trash", label: "Trash", icon: Trash2 },
    ...(hasAdminNavigation(user?.email)
      ? [{ href: "/admin", label: "Admin Settings", icon: ShieldCheck }]
      : []),
  ];
  const metadata = user?.user_metadata || {};
  const fullName =
    metadata.full_name || metadata.name || user?.email?.split("@")[0] || "User";
  const email = user?.email || "";
  const avatarUrl = metadata.avatar_url;
  const initial = fullName.substring(0, 1).toUpperCase();
  const timezone =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : "Asia/Calcutta";
  const getPageTitle = () => {
    const pathMap = {
      "/": "Dashboard - Overview",
      "/local": "Local Mesh - Sub-30ms Control",
      "/presets": "Presets - Overview",
      "/boards": "Rooms & Devices - Overview",
      "/schedules": "Schedules - Overview",
      "/alarms": "Alarms - Overview",
      "/analytics": "Energy - Overview",
      "/logs": "Activity Logs - Overview",
      "/trash": "Trash - Restore deleted items",
      "/support": "Support - Tickets",
      "/profile": "Profile - Account",
      "/settings": "Settings",
      "/admin": "Admin Settings",
    };
    return pathMap[pathname] || "Dashboard - Admin Overview";
  };
  const handlePointerDown = (e) => {
    if (!e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!e.target?.closest?.('[data-sheet-handle="1"]')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragStartYRef.current = e.clientY;
    dragYRef.current = 0;
    setCurrentY(0);
    setIsDragging(true);
  };
  const handlePointerMove = (e) => {
    if (!isDragging) return;
    const deltaY = e.clientY - dragStartYRef.current;
    if (deltaY <= 0) {
      dragYRef.current = 0;
      setCurrentY(0);
      return;
    }
    if (e.cancelable) e.preventDefault();
    dragYRef.current = deltaY;
    setCurrentY(deltaY);
  };
  const handlePointerEnd = () => {
    setIsDragging(false);
    if (dragYRef.current > 64) {
      setMobileOpen(false);
    }
    dragYRef.current = 0;
    setCurrentY(0);
  };
  if (
    isLoginPage ||
    cleanPath === "/pending" ||
    cleanPath === "/denied" ||
    cleanPath === "/admin" ||
    is404Page ||
    isPublicPage ||
    !user
  ) {
    return null;
  }
  const mobileLinks = [
    { href: "/", label: "Home", icon: LayoutGrid },
    { href: "/presets", label: "Presets", icon: SlidersHorizontal },
    { href: "/boards", label: "Boards", icon: Cpu },
    { href: "/local", label: "Local Control", icon: Zap },
    { href: "/schedules", label: "Schedules", icon: CalendarDays },
    { href: "/alarms", label: "Alarms", icon: AlarmClock },
    { href: "/settings", label: "Settings", icon: Settings },
    { href: "/analytics", label: "Analytics", icon: TrendingUp },
    { href: "/logs", label: "Logs", icon: History },
    { href: "/support", label: "Support", icon: Headset },
    { href: "/trash", label: "Trash", icon: Trash2 },
    ...(hasAdminNavigation(user?.email)
      ? [{ href: "/admin", label: "Admin Console", icon: ShieldCheck }]
      : []),
  ];
  const bottomBarLinks = mobileLinks.slice(0, 4);
  const sheetLinks = mobileLinks.slice(4);
  return (
    <>
      {" "}
      {/* Desktop Fixed Sidebar */}{" "}
      <aside
        className={`fixed left-0 top-0 bottom-0 h-screen border-r border-(--pg-line) bg-(--pg-side) z-50 max-md:hidden transition-[width] duration-200 ease-out ${sidebarPinned || sidebarLocalHover ? "w-64 shadow-xl" : "w-16"}`}
        onMouseEnter={() => setSidebarLocalHover(true)}
        onMouseLeave={() => {
          if (!sidebarPinned) setSidebarLocalHover(false);
        }}
        aria-label="Desktop navigation sidebar"
      >
        {" "}
        <NavbarSidebar
          pathname={pathname}
          links={links}
          manageLinks={manageLinks}
          isClientOnline={isClientOnline}
          handleOfflineLinkClick={handleOfflineLinkClick}
          sidebarPinned={sidebarPinned}
          sidebarLocalHover={sidebarLocalHover}
          toggleSidebarPinned={toggleSidebarPinned}
          collapseSidebar={collapseSidebar}
          timezone={timezone}
          avatarUrl={avatarUrl}
          fullName={fullName}
          initial={initial}
          email={email}
        />{" "}
      </aside>{" "}
      {/* Desktop Content Header */}{" "}
      <header className="desktop-shell-header fixed top-0 right-0 left-0 h-16 border-b border-border bg-header/90 backdrop-blur-md flex items-center justify-between px-6 z-40 max-md:hidden select-none">
        {" "}
        {/* Left: Page Title */}{" "}
        <div className="flex items-center gap-2">
          {" "}
          <span className="text-sm font-black text-text tracking-tight">
            {" "}
            {getPageTitle()}{" "}
          </span>{" "}
        </div>{" "}
        {/* Right: Theme Toggle, Notifications, Logout */}{" "}
        <div className="flex items-center gap-3">
          {" "}
          {/* Wi-Fi Client/Internet Network Status Indicator */}{" "}
          <div className="relative flex items-center" ref={wifiNetDropdownRef}>
            {" "}
            <button
              onClick={() => {
                setShowWifiNetDropdown(!showWifiNetDropdown);
                setShowWifiDropdown(false);
              }}
              className={`header-icon-sweep p-2 rounded-full border transition-all cursor-pointer flex items-center justify-center relative ${!wifiRouterOnline ? "border-red-500/30 bg-red-500/5 text-red-500 hover:bg-red-500/10 hover:border-red-500/50" : wifiIsCritical ? "border-red-500/30 bg-red-500/5 text-red-500 hover:bg-red-500/10 hover:border-red-500/50 animate-pulse" : wifiIsWeak ? "border-amber-500/30 bg-amber-500/5 text-amber-400 hover:bg-amber-500/10 hover:border-amber-500/50" : "border-border bg-transparent text-text-muted hover:bg-accent-bg hover:border-border/80"}`}
            >
              {" "}
              <WifiSignalIcon
                percentage={clientNetQuality.percentage}
                online={wifiRouterOnline}
                size={15}
                signalColor={wifiIconColor}
                connecting={isCheckingInternet}
              />{" "}
              {/* Weak signal pulse dot */}{" "}
              {wifiIsWeak && (
                <span
                  className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full border border-card ${wifiIsCritical ? "bg-red-500 animate-pulse" : "bg-amber-400 animate-pulse"}`}
                />
              )}{" "}
            </button>{" "}
            {/* Wi-Fi Network Dropdown Card */}{" "}
            {showWifiNetDropdown && (
              <div className="absolute right-0 top-full mt-2.5 w-72 rounded-2xl border border-border bg-card p-4 shadow-2xl z-50 flex flex-col gap-3 animate-scale-in">
                {" "}
                <div className="flex items-center justify-between border-b border-border pb-2">
                  {" "}
                  <span className="text-[10px] font-black text-text uppercase tracking-wider font-label-caps">
                    {" "}
                    Wi-Fi Router Status{" "}
                  </span>{" "}
                  <span
                    className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-md ${!wifiRouterOnline ? "bg-red-500/10 text-red-500 border border-red-500/20" : wifiIsCritical ? "bg-red-500/10 text-red-500 border border-red-500/20" : wifiIsWeak ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" : "bg-(--pg-brand-faint) text-(--pg-success) border border-(--pg-brand-soft)"}`}
                  >
                    {" "}
                    {!wifiRouterOnline
                      ? onEspSoftAp
                        ? "Local Mode"
                        : "Offline"
                      : wifiIsCritical
                        ? "Critical"
                        : wifiIsWeak
                          ? "Weak Signal"
                          : "Connected"}{" "}
                  </span>{" "}
                </div>{" "}
                <div className="flex flex-col gap-2 text-xs font-semibold select-none">
                  {" "}
                  {!wifiRouterOnline ? (
                    <div className="flex flex-col gap-1.5 text-[11px] text-text-muted">
                      {" "}
                      {onEspSoftAp ? (
                        <div className="p-2 rounded-lg bg-emerald-500/5 border border-emerald-500/20 text-[10px] text-emerald-300">
                          {" "}
                          ⚡ Connected to <strong>HOME-AUTO-LEADER</strong> —
                          this Wi-Fi has no internet by design. Use the ⚡ Local
                          Server panel or the Local tab for hardware
                          control.{" "}
                        </div>
                      ) : (
                        <div className="p-2 rounded-lg bg-red-500/5 border border-red-500/20 text-[10px] text-red-300">
                          {" "}
                          No internet on this network. Cloud features paused
                          until connectivity returns.{" "}
                        </div>
                      )}{" "}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5 text-[11px] text-text-muted">
                      {" "}
                      {/* Low signal warning banner */}{" "}
                      {wifiIsWeak && (
                        <div
                          className={`flex items-start gap-2 p-2 rounded-lg border text-[10px] font-semibold mb-0.5 ${wifiIsCritical ? "bg-red-500/8 border-red-500/20 text-red-400" : "bg-amber-500/8 border-amber-500/20 text-amber-400"}`}
                        >
                          {" "}
                          <span className="text-base leading-none mt-px">
                            {" "}
                            {wifiIsCritical ? "🔴" : "🟡"}{" "}
                          </span>{" "}
                          <div>
                            {" "}
                            <p className="font-bold">
                              {" "}
                              {wifiIsCritical
                                ? "Critical Wi-Fi Speed"
                                : "Low Wi-Fi Speed Detected"}{" "}
                            </p>{" "}
                            <p className="text-[9px] text-text-muted leading-tight mt-0.5">
                              {" "}
                              {wifiIsCritical
                                ? "Very poor signal quality. Real-time updates may fail or disconnect."
                                : "Signal degraded. Automations and updates may be slow or delayed."}{" "}
                            </p>{" "}
                          </div>{" "}
                        </div>
                      )}{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Download Speed:</span>{" "}
                        <span
                          className={`font-bold ${wifiIsCritical ? "text-red-400" : wifiIsWeak ? "text-amber-400" : "text-(--pg-success)"}`}
                        >
                          {" "}
                          {clientNetQuality.downlink !== null
                            ? `${clientNetQuality.downlink} Mbps`
                            : "—"}{" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Latency (RTT):</span>{" "}
                        <span
                          className={`font-bold ${clientNetQuality.rtt > 300 ? "text-red-400" : clientNetQuality.rtt > 150 ? "text-amber-400" : "text-text"}`}
                        >
                          {" "}
                          {clientNetQuality.rtt !== null
                            ? `${clientNetQuality.rtt} ms`
                            : "~14 ms"}{" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Network Type:</span>{" "}
                        <span className="text-text font-bold uppercase">
                          {" "}
                          {clientNetQuality.effectiveType || "802.11ax"}{" "}
                        </span>{" "}
                      </div>{" "}
                      {/* Live signal bar visualization */}{" "}
                      <div className="flex items-center gap-1.5 pt-1">
                        {" "}
                        <span className="text-[9px] text-text-muted">
                          {" "}
                          Signal:{" "}
                        </span>{" "}
                        <div className="flex items-end gap-0.5">
                          {" "}
                          {[1, 2, 3, 4].map((i) => (
                            <div
                              key={i}
                              className={`rounded-sm transition-all duration-500 ${i <= clientNetQuality.bars ? (wifiIsCritical ? "bg-red-500" : wifiIsWeak ? "bg-amber-400" : "bg-(--pg-success)") : "bg-border"}`}
                              style={{ width: 4, height: 4 + i * 3 }}
                            />
                          ))}{" "}
                        </div>{" "}
                        <span
                          className={`text-[9px] font-bold ml-1 ${wifiIsCritical ? "text-red-400" : wifiIsWeak ? "text-amber-400" : "text-(--pg-success)"}`}
                        >
                          {" "}
                          {clientNetQuality.bars * 25}%{" "}
                        </span>{" "}
                      </div>{" "}
                    </div>
                  )}{" "}
                </div>{" "}
              </div>
            )}{" "}
          </div>{" "}
          {/* Switchboard Board Range Status Indicator */}{" "}
          <div className="relative flex items-center" ref={wifiDropdownRef}>
            {" "}
            <button
              onClick={() => {
                setShowWifiDropdown(!showWifiDropdown);
                setShowWifiNetDropdown(false);
              }}
              className={`header-icon-sweep p-2 rounded-full border transition-all cursor-pointer flex items-center justify-center ${boards.length === 0 ? "border-border bg-transparent text-text-muted/40 hover:text-text-muted hover:border-border/80" : !overallWifi.online ? "border-red-500/30 bg-red-500/5 text-red-500 hover:bg-red-500/10 hover:border-red-500/50" : "border-(--pg-brand-line) bg-(--pg-brand-ghost) text-(--pg-success) hover:bg-(--pg-brand-faint) hover:border-(--pg-brand-line)"}`}
              title={`ESP32 connection: ${overallWifi.online ? `${Math.round(overallWifi.percentage)}% signal` : "offline"}${esp32HoverSignal?.distance != null ? ` · estimated ${esp32HoverSignal.distance} m` : " · RSSI unavailable"}`}
            >
              {" "}
              <BoardSignalIcon
                percentage={overallWifi.percentage}
                online={overallWifi.online}
                size={15}
                connecting={isProbing}
              />{" "}
            </button>{" "}
            {/* Board Range Dropdown Card */}{" "}
            {showWifiDropdown && (
              <div className="absolute right-0 top-full mt-2.5 w-80 rounded-2xl border border-border bg-card p-4 shadow-2xl z-50 flex flex-col gap-3 animate-scale-in">
                {" "}
                <div className="flex items-center justify-between border-b border-border pb-2">
                  {" "}
                  <span className="text-[10px] font-black text-text uppercase tracking-wider font-label-caps">
                    {" "}
                    Board Connection{" "}
                  </span>{" "}
                  <span
                    className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-md ${boards.length === 0 ? "bg-border text-text-muted" : !overallWifi.online ? "bg-red-500/10 text-red-500 border border-red-500/20" : "bg-(--pg-brand-faint) text-(--pg-success) border border-(--pg-brand-soft)"}`}
                  >
                    {" "}
                    {boards.length === 0
                      ? "No Hardware"
                      : boards.every((b) => isBoardOnline(b.last_seen))
                        ? "All Connected"
                        : overallWifi.online
                          ? "Partial Connection"
                          : "All Offline"}{" "}
                  </span>{" "}
                </div>{" "}
                <div className="flex flex-col gap-2.5 max-h-[220px] overflow-y-auto select-none">
                  {" "}
                  {boards.length === 0 ? (
                    <div className="text-center py-4 flex flex-col items-center gap-2">
                      {" "}
                      <WifiOff className="text-text-muted/30" size={24} />{" "}
                      <p className="text-[11px] text-text-muted font-bold leading-normal px-4">
                        {" "}
                        No active ESP32 switchboards have been added. Visit the{" "}
                        <Link href="/boards" className="text-accent underline">
                          {" "}
                          Boards Manager{" "}
                        </Link>{" "}
                        to connect a device.{" "}
                      </p>{" "}
                    </div>
                  ) : (
                    boards.map((b) => {
                      const online = isBoardOnline(b.last_seen);
                      const sig = getBoardSignal(b, online);
                      return (
                        <div
                          key={b.id}
                          className={`p-3 rounded-xl border flex flex-col gap-1.5 transition-all ${online ? "border-accent-bg bg-accent-bg/5 hover:bg-accent-bg/10" : "border-red-500/10 bg-red-500/5"}`}
                        >
                          {" "}
                          <div className="flex items-center justify-between">
                            {" "}
                            <span className="text-xs font-extrabold text-text truncate max-w-[150px]">
                              {" "}
                              {b.name}{" "}
                            </span>{" "}
                            <span
                              className={`text-[9px] font-black uppercase tracking-wider ${online ? "text-accent" : "text-red-500"}`}
                            >
                              {" "}
                              {online ? "Online" : "Offline"}{" "}
                            </span>{" "}
                          </div>{" "}
                          {online ? (
                            <div className="flex flex-col gap-1">
                              {" "}
                              <div className="flex justify-between items-center text-[10px] font-semibold text-text-muted">
                                {" "}
                                <span>Signal Strength:</span>{" "}
                                <span className="text-text font-bold">
                                  {" "}
                                  {sig.quality}{" "}
                                </span>{" "}
                              </div>{" "}
                              <div className="w-full h-1 bg-border rounded-full overflow-hidden mt-0.5">
                                {" "}
                                <div
                                  className="h-full bg-accent transition-all duration-500"
                                  style={{ width: `${sig.percentage}%` }}
                                />{" "}
                              </div>{" "}
                              <div className="flex justify-between items-center text-[9px] text-text-muted/80 mt-0.5">
                                {" "}
                                <span>Link Speed:</span>{" "}
                                <span className="text-text font-semibold">
                                  {" "}
                                  {sig.speed}{" "}
                                </span>{" "}
                              </div>{" "}
                              <div className="flex justify-between items-center text-[9px] text-text-muted/80 mt-0.2">
                                {" "}
                                <span>Approx. Distance:</span>{" "}
                                <span>
                                  {sig.distance == null
                                    ? "Not reported"
                                    : `${sig.distance} meters`}
                                </span>{" "}
                              </div>{" "}
                            </div>
                          ) : (
                            <div className="flex flex-col gap-1 text-[10px] leading-relaxed font-semibold text-red-500/90">
                              {" "}
                              <p className="flex items-center gap-1">
                                {" "}
                                No recent board check-in.{" "}
                              </p>{" "}
                              <p className="text-[9px] text-text-muted leading-tight mt-0.5">
                                {" "}
                                Connection loss alone does not switch relays.
                                Check Wi-Fi, tunnel, and board power.{" "}
                              </p>{" "}
                            </div>
                          )}{" "}
                        </div>
                      );
                    })
                  )}{" "}
                </div>{" "}
              </div>
            )}{" "}
          </div>{" "}
          {/* ESP32 Local Mesh / Server Status Indicator */}{" "}
          <div
            className="relative flex items-center"
            ref={localMeshDropdownRef}
          >
            {" "}
            <button
              onClick={() => {
                setShowLocalMeshDropdown(!showLocalMeshDropdown);
                setShowWifiDropdown(false);
                setShowWifiNetDropdown(false);
              }}
              className={`header-icon-sweep p-2 rounded-full border transition-all cursor-pointer flex items-center justify-center relative ${isLocalConnected ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 hover:border-emerald-500/60 shadow-[0_0_12px_rgba(16,185,129,0.15)]" : "border-border bg-transparent text-text-muted/40 hover:text-text-muted hover:border-border/80"}`}
              title={`ESP32 link: ${localSignalQuality}${localRssi !== null ? ` · ${localRssi} dBm · estimated ${localEstimatedDistance} m` : ""}`}
            >
              {" "}
              <Zap
                size={15}
                className={`transition-transform duration-300 ${isLocalConnected ? "fill-emerald-400 text-emerald-400" : ""}`}
              />{" "}
              {isLocalConnected && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full border border-card bg-emerald-400 animate-pulse" />
              )}{" "}
            </button>{" "}
            {/* Local Mesh Dropdown Card */}{" "}
            {showLocalMeshDropdown && (
              <div className="absolute right-0 top-full mt-2.5 w-80 rounded-2xl border border-border bg-card p-4 shadow-2xl z-50 flex flex-col gap-3 animate-scale-in">
                {" "}
                <div className="flex items-center justify-between border-b border-border pb-2">
                  {" "}
                  <div className="flex items-center gap-1.5">
                    {" "}
                    <Zap
                      size={14}
                      className={
                        isLocalConnected
                          ? "text-emerald-400"
                          : "text-text-muted"
                      }
                    />{" "}
                    <span className="text-[10px] font-black text-text uppercase tracking-wider font-label-caps">
                      {" "}
                      ESP32 Local Server{" "}
                    </span>{" "}
                  </div>{" "}
                  <span
                    className={`text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-md ${isLocalConnected ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "bg-border text-text-muted"}`}
                  >
                    {" "}
                    {isLocalConnected ? "AP Active" : "Off Mesh"}{" "}
                  </span>{" "}
                </div>{" "}
                <div className="flex flex-col gap-2 text-xs font-semibold select-none">
                  {" "}
                  {isLocalConnected ? (
                    <div className="flex flex-col gap-2 text-[11px] text-text-muted">
                      {" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Gateway Address:</span>{" "}
                        <span className="text-emerald-400 font-mono font-bold">
                          {" "}
                          {localUrl}{" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Mesh Role:</span>{" "}
                        <span className="text-text font-bold uppercase">
                          {" "}
                          {leaderNode?.role || "Leader Node"}{" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Local Latency:</span>{" "}
                        <span className="text-emerald-400 font-bold">
                          {" "}
                          &lt; 8 ms (Direct RF){" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="p-2 rounded-lg bg-emerald-500/5 border border-emerald-500/20 text-[10px] text-emerald-300">
                        {" "}
                        ⚡ Autonomous sub-100ms hardware control active. No
                        cloud or router required.{" "}
                      </div>{" "}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2 text-[10px] text-text-muted leading-relaxed">
                      {" "}
                      <p className="font-bold text-text">
                        {" "}
                        Not connected to ESP32 SoftAP{" "}
                      </p>{" "}
                      <p className="text-[9px]">
                        {" "}
                        To control devices without internet, connect your device
                        to the{" "}
                        <strong className="text-text font-mono">
                          {" "}
                          HOME-AUTO-XXXX{" "}
                        </strong>{" "}
                        Wi-Fi network.{" "}
                      </p>{" "}
                    </div>
                  )}{" "}
                </div>{" "}
              </div>
            )}{" "}
          </div>{" "}
          <ThemeToggle size={15} />{" "}
          <FeatureNotificationBell
            announcements={announcements}
            unreadCount={unreadAnnouncementCount}
            open={showNotifications}
            notificationPermission={notificationPermission}
            onEnableNotifications={enableNotifications}
            onToggle={() =>
              showNotifications
                ? setShowNotifications(false)
                : openNotifications()
            }
            onClose={() => setShowNotifications(false)}
          />{" "}
          {/* User avatar + profile menu */}{" "}
          <div
            ref={profileMenuRef}
            className="relative flex items-center gap-1"
          >
            {" "}
            <button
              type="button"
              onClick={() => setShowProfileMenu((v) => !v)}
              className="header-icon-sweep inline-flex h-9 min-w-[58px] items-center justify-center gap-1.5 rounded-full border border-border bg-card px-1.5 font-extrabold text-text-muted transition-all hover:border-accent/50 hover:text-accent cursor-pointer"
              aria-label="Open account menu"
              aria-expanded={showProfileMenu}
            >
              {" "}
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={fullName}
                  className="h-6 w-6 shrink-0 rounded-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-bg text-[11px] font-black text-accent">{initial}</span>
              )}
              <ChevronDown
                size={14}
                className={`transition-transform duration-200 ${showProfileMenu ? "rotate-180" : ""}`}
              />
            </button>{" "}
            {showProfileMenu && (
              <div className="absolute right-0 top-full mt-2 w-60 rounded-2xl border border-border bg-card p-2 shadow-2xl z-50 animate-scale-in">
                {" "}
                <div className="px-3 py-2.5 border-b border-border mb-1">
                  {" "}
                  <p className="text-xs font-black text-text truncate">
                    {" "}
                    {fullName}{" "}
                  </p>{" "}
                  <p className="text-[11px] text-text-muted truncate mt-0.5">
                    {" "}
                    {email}{" "}
                  </p>{" "}
                </div>{" "}
                <Link
                  href="/profile"
                  onClick={() => setShowProfileMenu(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold text-text-muted hover:bg-accent-bg hover:text-accent transition-all"
                >
                  {" "}
                  <span className="w-7 h-7 rounded-full bg-accent-bg text-accent flex items-center justify-center text-[11px] font-black shrink-0 overflow-hidden">
                    {" "}
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt=""
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span>{initial}</span>
                    )}{" "}
                  </span>{" "}
                  View Profile{" "}
                </Link>{" "}
                <Link
                  href="/settings"
                  onClick={() => setShowProfileMenu(false)}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold text-text-muted hover:bg-accent-bg hover:text-accent transition-all"
                >
                  {" "}
                  <span className="w-7 h-7 rounded-full bg-accent-bg text-accent flex items-center justify-center shrink-0">
                    {" "}
                    <Settings size={13} />{" "}
                  </span>{" "}
                  Settings{" "}
                </Link>{" "}
                {showInstallBtn && (
                  <button type="button" onClick={() => { setShowProfileMenu(false); void handleInstallClick(); }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold text-text-muted transition-colors hover:bg-accent-bg hover:text-accent">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-bg text-accent"><Download size={14} /></span>
                    Install App
                  </button>
                )}
                <button
                  onClick={() => {
                    setShowProfileMenu(false);
                    setShowLogoutModal(true);
                  }}
                  className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold text-(--pg-error) hover:bg-(--pg-error-faint) transition-all cursor-pointer"
                >
                  {" "}
                  <LogOut size={14} /> Log Out{" "}
                </button>{" "}
              </div>
            )}{" "}
          </div>{" "}
        </div>{" "}
      </header>{" "}
      {/* Mobile Top Header */}{" "}
      <header className="fixed top-0 left-0 right-0 h-14 border-b border-border bg-header/90 backdrop-blur-md flex items-center justify-between px-4 z-40 md:hidden select-none">
        {" "}
        <Link
          href="/"
          className="flex items-center gap-2 text-sm sm:text-base font-black text-accent tracking-tight whitespace-nowrap shrink-0"
        >
          {" "}
          <span className="flex h-10   items-center justify-center overflow-hidden rounded-full ">
            {" "}
            <img
              src="/vikatech_logo.png"
              alt="VikaTech"
              className="h-full w-full object-contain"
            />{" "}
          </span>{" "}
        </Link>{" "}
        <div className="flex items-center gap-2">
          {" "}
          {/* Wi-Fi Client/Internet Network Status Indicator (Mobile) */}{" "}
          <div
            className="relative flex items-center"
            ref={wifiNetDropdownRefMobile}
          >
            {" "}
            <button
              onClick={() => {
                setShowWifiNetDropdownMobile(!showWifiNetDropdownMobile);
                setShowWifiDropdownMobile(false);
              }}
              className={`header-icon-sweep p-2 rounded-full border transition-all cursor-pointer flex items-center justify-center ${!wifiRouterOnline ? "border-red-500/30 bg-red-500/5 text-red-500 hover:bg-red-500/10 hover:border-red-500/50" : "border-border bg-transparent text-text-muted hover:bg-accent-bg hover:border-border/80"}`}
            >
              {" "}
              <WifiSignalIcon
                percentage={wifiRouterOnline ? 100 : 0}
                online={wifiRouterOnline}
                size={14}
                connecting={isCheckingInternet}
              />{" "}
            </button>{" "}
            {/* Mobile Dropdown Card */}{" "}
            {showWifiNetDropdownMobile && (
              <div className="fixed top-[70px] right-4 w-[280px] rounded-2xl border border-border bg-card p-4 shadow-2xl z-50 flex flex-col gap-3 animate-scale-in">
                {" "}
                <div className="flex items-center justify-between border-b border-border pb-2">
                  {" "}
                  <span className="text-[10px] font-black text-text uppercase tracking-wider font-label-caps font-bold">
                    {" "}
                    Network Wi-Fi{" "}
                  </span>{" "}
                  <span
                    className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded-md ${wifiRouterOnline ? "bg-accent-bg text-accent border border-accent/20" : "bg-red-500/10 text-red-500 border border-red-500/20"}`}
                  >
                    {" "}
                    {wifiRouterOnline
                      ? "Connected"
                      : onEspSoftAp
                        ? "Local Mode"
                        : "Offline"}{" "}
                  </span>{" "}
                </div>{" "}
                <div className="flex flex-col gap-1.5 text-[10px] text-text-muted font-semibold select-none">
                  {" "}
                  {wifiRouterOnline ? (
                    <>
                      {" "}
                      {(wifiIsCritical || wifiIsWeak) && (
                        <div className="flex items-start gap-1.5 p-2 rounded-lg bg-amber-500/5 border border-amber-500/20 text-[9px] text-amber-300">
                          {" "}
                          <span className="text-base leading-none mt-px">
                            {" "}
                            {wifiIsCritical ? "🔴" : "🟡"}{" "}
                          </span>{" "}
                          <div>
                            {" "}
                            <p className="font-bold">
                              {" "}
                              {wifiIsCritical
                                ? "Critical Wi-Fi Speed"
                                : "Low Wi-Fi Speed Detected"}{" "}
                            </p>{" "}
                            <p className="text-[9px] text-text-muted leading-tight mt-0.5">
                              {" "}
                              {wifiIsCritical
                                ? "Very poor signal quality. Real-time updates may fail or disconnect."
                                : "Signal degraded. Automations and updates may be slow or delayed."}{" "}
                            </p>{" "}
                          </div>{" "}
                        </div>
                      )}{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Download Speed:</span>{" "}
                        <span
                          className={`font-bold ${wifiIsCritical ? "text-red-400" : wifiIsWeak ? "text-amber-400" : "text-(--pg-success)"}`}
                        >
                          {" "}
                          {clientNetQuality.downlink !== null
                            ? `${clientNetQuality.downlink} Mbps`
                            : "—"}{" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Latency (RTT):</span>{" "}
                        <span
                          className={`font-bold ${clientNetQuality.rtt > 300 ? "text-red-400" : clientNetQuality.rtt > 150 ? "text-amber-400" : "text-text"}`}
                        >
                          {" "}
                          {clientNetQuality.rtt !== null
                            ? `${clientNetQuality.rtt} ms`
                            : "~14 ms"}{" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Network Type:</span>{" "}
                        <span className="text-text font-bold uppercase">
                          {" "}
                          {clientNetQuality.effectiveType || "802.11ax"}{" "}
                        </span>{" "}
                      </div>{" "}
                      {/* Live signal bar visualization */}{" "}
                      <div className="flex items-center gap-1.5 pt-1">
                        {" "}
                        <span className="text-[9px] text-text-muted">
                          {" "}
                          Signal:{" "}
                        </span>{" "}
                        <div className="flex items-end gap-0.5">
                          {" "}
                          {[1, 2, 3, 4].map((i) => (
                            <div
                              key={i}
                              className={`rounded-sm transition-all duration-500 ${i <= clientNetQuality.bars ? (wifiIsCritical ? "bg-red-500" : wifiIsWeak ? "bg-amber-400" : "bg-(--pg-success)") : "bg-border"}`}
                              style={{ width: 4, height: 4 + i * 3 }}
                            />
                          ))}{" "}
                        </div>{" "}
                        <span
                          className={`text-[9px] font-bold ml-1 ${wifiIsCritical ? "text-red-400" : wifiIsWeak ? "text-amber-400" : "text-(--pg-success)"}`}
                        >
                          {" "}
                          {clientNetQuality.bars * 25}%{" "}
                        </span>{" "}
                      </div>{" "}
                    </>
                  ) : (
                    <div className="flex flex-col gap-1 text-[9px] leading-relaxed text-red-500/90 font-semibold">
                      {" "}
                      {onEspSoftAp ? (
                        <>
                          {" "}
                          <p className="text-emerald-400">
                            {" "}
                            ⚡ Connected to HOME-AUTO-LEADER{" "}
                          </p>{" "}
                          <p className="text-text-muted/80 leading-tight mt-0.5">
                            {" "}
                            This Wi-Fi has no internet by design. Open the Local
                            tab for offline hardware control.{" "}
                          </p>{" "}
                        </>
                      ) : (
                        <>
                          {" "}
                          <p>⚠️ No Internet or Wi-Fi Router Connection</p>{" "}
                          <p className="text-text-muted/80 leading-tight mt-0.5">
                            {" "}
                            Your client terminal is offline. Please check your
                            local Wi-Fi router connectivity.{" "}
                          </p>{" "}
                        </>
                      )}{" "}
                    </div>
                  )}{" "}
                </div>{" "}
              </div>
            )}{" "}
          </div>{" "}
          {/* Switchboard Board Range Status Indicator (Mobile) */}{" "}
          <div
            className="relative flex items-center"
            ref={wifiDropdownRefMobile}
          >
            {" "}
            <button
              onClick={() => {
                setShowWifiDropdownMobile(!showWifiDropdownMobile);
                setShowWifiNetDropdownMobile(false);
              }}
              className={`header-icon-sweep p-2 rounded-full border transition-all cursor-pointer flex items-center justify-center ${boards.length === 0 ? "border-border bg-transparent text-text-muted/40" : !overallWifi.online ? "border-red-500/30 bg-red-500/5 text-red-500 hover:bg-red-500/10 hover:border-red-500/50" : "border-(--pg-brand-line) bg-(--pg-brand-ghost) text-(--pg-success) hover:bg-(--pg-brand-faint) hover:border-(--pg-brand-line)"}`}
            >
              {" "}
              <BoardSignalIcon
                percentage={overallWifi.percentage}
                online={overallWifi.online}
                size={14}
                connecting={isProbing}
              />{" "}
            </button>{" "}
            {/* Mobile Dropdown Card */}{" "}
            {showWifiDropdownMobile && (
              <div className="fixed top-[70px] right-4 w-[280px] rounded-2xl border border-border bg-card p-4 shadow-2xl z-50 flex flex-col gap-3 animate-scale-in">
                {" "}
                <div className="flex items-center justify-between border-b border-border pb-2">
                  {" "}
                  <span className="text-[10px] font-black text-text uppercase tracking-wider font-label-caps font-bold">
                    {" "}
                    Board Connection{" "}
                  </span>{" "}
                  <span
                    className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded-md ${boards.length === 0 ? "bg-border text-text-muted" : !overallWifi.online ? "bg-red-500/10 text-red-500 border border-red-500/20" : "bg-(--pg-brand-faint) text-(--pg-success) border border-(--pg-brand-soft)"}`}
                  >
                    {" "}
                    {boards.length === 0
                      ? "No HW"
                      : boards.every((b) => isBoardOnline(b.last_seen))
                        ? "Online"
                        : overallWifi.online
                          ? "Partial"
                          : "Offline"}{" "}
                  </span>{" "}
                </div>{" "}
                <div className="flex flex-col gap-2.5 max-h-[220px] overflow-y-auto select-none">
                  {" "}
                  {boards.length === 0 ? (
                    <div className="text-center py-4 flex flex-col items-center gap-2">
                      {" "}
                      <WifiOff className="text-text-muted/30" size={20} />{" "}
                      <p className="text-[10px] text-text-muted font-semibold leading-normal px-2">
                        {" "}
                        No active switchboards. Add a device on the Boards
                        screen.{" "}
                      </p>{" "}
                    </div>
                  ) : (
                    boards.map((b) => {
                      const online = isBoardOnline(b.last_seen);
                      const sig = getBoardSignal(b, online);
                      return (
                        <div
                          key={b.id}
                          className={`p-2.5 rounded-xl border flex flex-col gap-1.5 transition-all ${online ? "border-accent-bg bg-accent-bg/5" : "border-red-500/10 bg-red-500/5"}`}
                        >
                          {" "}
                          <div className="flex items-center justify-between">
                            {" "}
                            <span className="text-xs font-extrabold text-text truncate max-w-[130px]">
                              {" "}
                              {b.name}{" "}
                            </span>{" "}
                            <span
                              className={`text-[8px] font-black uppercase tracking-wider ${online ? "text-accent" : "text-red-500"}`}
                            >
                              {" "}
                              {online ? "Online" : "Offline"}{" "}
                            </span>{" "}
                          </div>{" "}
                          {online ? (
                            <div className="flex flex-col gap-1">
                              {" "}
                              <div className="flex justify-between items-center text-[9px] font-semibold text-text-muted">
                                {" "}
                                <span>Signal:</span>{" "}
                                <span>
                                  {" "}
                                  {sig.rssi == null
                                    ? sig.quality
                                    : `${sig.quality} (${sig.rssi} dBm)`}{" "}
                                </span>{" "}
                              </div>{" "}
                              <div className="flex justify-between items-center text-[9px] font-semibold text-text-muted mt-0.5">
                                {" "}
                                <span>Speed:</span>{" "}
                                <span className="text-text font-bold">
                                  {" "}
                                  {sig.speed}{" "}
                                </span>{" "}
                              </div>{" "}
                              <div className="flex justify-between items-center text-[9px] font-semibold text-text-muted mt-0.5">
                                {" "}
                                <span>Distance:</span>{" "}
                                <span className="text-text font-bold">
                                  {" "}
                                  {sig.distance == null
                                    ? "Not reported"
                                    : `${sig.distance} m`}{" "}
                                </span>{" "}
                              </div>{" "}
                              <div className="w-full h-1 bg-border rounded-full overflow-hidden mt-0.5">
                                {" "}
                                <div
                                  className="h-full bg-accent transition-all duration-500"
                                  style={{ width: `${sig.percentage}%` }}
                                />{" "}
                              </div>{" "}
                            </div>
                          ) : (
                            <div className="flex flex-col gap-1 text-[9px] leading-relaxed font-semibold text-red-500/90">
                              {" "}
                              <p>No recent board check-in.</p>{" "}
                              <p className="text-[8px] text-text-muted/80 leading-tight">
                                {" "}
                                Connection loss alone won't switch relays.
                                Check Wi-Fi, tunnel, or board power.{" "}
                              </p>{" "}
                            </div>
                          )}{" "}
                        </div>
                      );
                    })
                  )}{" "}
                </div>{" "}
              </div>
            )}{" "}
          </div>{" "}
          {/* Switchboard ESP32 Local Server Status Indicator (Mobile) */}{" "}
          <div
            className="relative flex items-center"
            ref={localMeshDropdownRefMobile}
          >
            {" "}
            <button
              onClick={() => {
                setShowLocalMeshDropdownMobile(!showLocalMeshDropdownMobile);
                setShowWifiDropdownMobile(false);
                setShowWifiNetDropdownMobile(false);
              }}
              className={`header-icon-sweep p-2 rounded-full border transition-all cursor-pointer flex items-center justify-center ${isLocalConnected ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400" : "border-border bg-transparent text-text-muted/40"}`}
            >
              {" "}
              <Zap
                size={14}
                className={
                  isLocalConnected ? "fill-emerald-400 text-emerald-400" : ""
                }
              />{" "}
            </button>{" "}
            {/* Mobile Dropdown Card */}{" "}
            {showLocalMeshDropdownMobile && (
              <div className="fixed top-[70px] right-4 w-[280px] rounded-2xl border border-border bg-card p-4 shadow-2xl z-50 flex flex-col gap-3 animate-scale-in">
                {" "}
                <div className="flex items-center justify-between border-b border-border pb-2">
                  {" "}
                  <span className="text-[10px] font-black text-text uppercase tracking-wider font-label-caps font-bold">
                    {" "}
                    ESP32 Local Mesh{" "}
                  </span>{" "}
                  <span
                    className={`text-[8px] font-extrabold uppercase px-1.5 py-0.5 rounded-md ${isLocalConnected ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "bg-border text-text-muted"}`}
                  >
                    {" "}
                    {isLocalConnected ? "Connected" : "Disconnected"}{" "}
                  </span>{" "}
                </div>{" "}
                <div className="flex flex-col gap-2 text-[10px] text-text-muted font-semibold select-none">
                  {" "}
                  {isLocalConnected ? (
                    <>
                      {" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Gateway Address:</span>{" "}
                        <span className="text-emerald-400 font-mono font-bold">
                          {" "}
                          {localUrl}{" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Mesh Role:</span>{" "}
                        <span className="text-text font-bold uppercase">
                          {" "}
                          {leaderNode?.role || "Leader Node"}{" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="flex justify-between">
                        {" "}
                        <span>Local Latency:</span>{" "}
                        <span className="text-emerald-400 font-bold">
                          {" "}
                          &lt; 8 ms (Direct RF){" "}
                        </span>{" "}
                      </div>{" "}
                      <div className="p-2 rounded-lg bg-emerald-500/5 border border-emerald-500/20 text-[9px] text-emerald-300">
                        {" "}
                        ⚡ Autonomous sub-100ms hardware control active. No
                        cloud or router required.{" "}
                      </div>{" "}
                    </>
                  ) : (
                    <div className="flex flex-col gap-1 text-[9px] leading-relaxed text-text-muted">
                      {" "}
                      <p className="font-bold text-text">
                        {" "}
                        Not connected to ESP32 SoftAP{" "}
                      </p>{" "}
                      <p>
                        {" "}
                        To control devices without internet, connect your device
                        to the{" "}
                        <strong className="text-text font-mono">
                          {" "}
                          HOME-AUTO-XXXX{" "}
                        </strong>{" "}
                        Wi-Fi network.{" "}
                      </p>{" "}
                    </div>
                  )}{" "}
                </div>{" "}
              </div>
            )}{" "}
          </div>{" "}
          <FeatureNotificationBell
            announcements={announcements}
            unreadCount={unreadAnnouncementCount}
            open={showNotifications}
            mobile
            notificationPermission={notificationPermission}
            onEnableNotifications={enableNotifications}
            onToggle={() =>
              showNotifications
                ? setShowNotifications(false)
                : openNotifications()
            }
            onClose={() => setShowNotifications(false)}
          />{" "}
          <ThemeToggle size={14} />{" "}
        </div>{" "}
      </header>{" "}
      {/* Logout Confirmation Modal */}{" "}
      <NavbarMobileMenu
        pathname={pathname}
        bottomBarLinks={bottomBarLinks}
        sheetLinks={sheetLinks}
        isClientOnline={isClientOnline}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
        handleOfflineLinkClick={handleOfflineLinkClick}
        currentY={currentY}
        setCurrentY={setCurrentY}
        handlePointerDown={handlePointerDown}
        handlePointerMove={handlePointerMove}
        handlePointerEnd={handlePointerEnd}
        isDragging={isDragging}
        sheetContentRef={sheetContentRef}
        fullName={fullName}
        email={email}
        avatarUrl={avatarUrl}
        initial={initial}
        onRequestLogout={() => setShowLogoutModal(true)}
        timezone={timezone}
      />{" "}
      {showLogoutModal && (
        <div
          className="vt-desktop-drawer fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 backdrop-blur-sm animate-fade-in"
          onClick={() => setShowLogoutModal(false)}
        >
          {" "}
          <div
            className="vt-desktop-drawer-panel bg-card border border-border rounded-[18px] p-6 w-[min(100%-40px,360px)] shadow-2xl flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            {" "}
            <div className="flex flex-col gap-1">
              {" "}
              <h3 className="text-base font-extrabold text-text">
                Log out?
              </h3>{" "}
              <p className="text-xs text-text-muted font-semibold leading-relaxed">
                {" "}
                Are you sure you want to log out of your Smart Home
                account?{" "}
              </p>{" "}
            </div>{" "}
            <div className="flex gap-2.5 justify-end">
              {" "}
              <button
                onClick={() => setShowLogoutModal(false)}
                className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-border bg-card px-4 text-xs font-semibold text-text hover:bg-card-alt cursor-pointer transition-all"
              >
                {" "}
                Cancel{" "}
              </button>{" "}
              <button
                onClick={handleLogout}
                className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-red-500 px-4 text-xs font-extrabold text-white hover:bg-red-600 cursor-pointer transition-all"
              >
                {" "}
                Log Out{" "}
              </button>{" "}
            </div>{" "}
          </div>{" "}
        </div>
      )}{" "}
      {offlineToast && (
        <div className="fixed top-16 sm:top-20 right-3 left-3 sm:left-auto sm:right-6 z-[10001] bg-card border border-amber-500/50 text-text px-4 py-3 rounded-xl shadow-2xl animate-scale-in text-xs font-bold flex items-center justify-between sm:justify-start gap-2 max-w-md">
          {" "}
          <div className="flex items-center gap-2">
            {" "}
            <Zap className="w-4 h-4 text-amber-400 animate-pulse shrink-0" />{" "}
            <span className="leading-snug">{offlineToast}</span>{" "}
          </div>{" "}
        </div>
      )}{" "}
    </>
  );
}
