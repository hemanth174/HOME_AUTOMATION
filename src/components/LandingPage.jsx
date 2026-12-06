"use client";

import { useRouter } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import CursorGlow from "./CursorGlow";
import LandingPageHeader from "./LandingPageHeader";
import DashboardTools from "./DashboardTools";
import LandingHero from "./LandingHero";
import LandingAudience from "./LandingAudience";
import LandingHardware from "./LandingHardware";
import LandingHardwareStory from "./LandingHardwareStory";
import LandingFeatureMap from "./LandingFeatureMap";
import LandingDualPlane from "./LandingDualPlane";
import LandingShowcase from "./LandingShowcase";
import LandingAnalytics from "./LandingAnalytics";
import LandingJourney from "./LandingJourney";
import VoiceSubscriptionSection from "./VoiceSubscriptionSection";
import SoftwareSubscriptionSection from "./SoftwareSubscriptionSection";
import LandingCta from "./LandingCta";
import LandingFooter from "./LandingFooter";
import LandingDownloadCenter from "./LandingDownloadCenter";
import { copyTextToClipboard } from "@/lib/clipboard";
import "./landing-experience.css";

const NAV_ITEMS = [
  { id: "home", label: "Home", target: "top" },
  { id: "commercial", label: "Commercial", target: "commercial" },
  { id: "v4", label: "The V4", target: "v4" },
  { id: "components", label: "Inside the system", target: "components" },
  { id: "dual-plane", label: "Dual-Plane", target: "dual-plane" },
  { id: "showcase3d", label: "3D Explorer", target: "showcase3d" },
  { id: "analytics", label: "Analytics", target: "analytics" },
  { id: "journey", label: "Our Journey", target: "journey" },
  { id: "downloads", label: "Get the app", target: "downloads" },
];

export default function LandingPage() {
  const router = useRouter();
  const [activeTab3D, setActiveTab3D] = useState("pcb");
  const videoRef = useRef(null);
  const cartRef = useRef(null);
  const [cartCount, setCartCount] = useState(0);
  const [cartPop, setCartPop] = useState(false);
  const [cartShake, setCartShake] = useState(false);
  const [flyItem, setFlyItem] = useState(null);
  const [activeNav, setActiveNav] = useState("home");
  const [showStorageNotice, setShowStorageNotice] = useState(false);

  useEffect(() => {
    try { setShowStorageNotice(localStorage.getItem("vikatech_storage_notice_v1") !== "seen"); } catch {
      setShowStorageNotice(true);
    }
  }, []);

  const dismissStorageNotice = () => {
    try { localStorage.setItem("vikatech_storage_notice_v1", "seen"); } catch {}
    setShowStorageNotice(false);
  };

  const handleAddToCart = (e, navigateTo) => {
    const rect = cartRef.current?.getBoundingClientRect();
    const toX = rect
      ? rect.left + rect.width / 2
      : typeof window !== "undefined"
        ? window.innerWidth - 48
        : 0;
    const toY = rect ? rect.top + rect.height / 2 : 48;
    setFlyItem({
      id: Date.now(),
      fromX: e.clientX,
      fromY: e.clientY,
      toX,
      toY,
    });
    setCartCount((c) => c + 1);
    setCartPop(false);
    setCartShake(false);
    requestAnimationFrame(() => {
      setCartPop(true);
      setCartShake(true);
    });
    setTimeout(() => setFlyItem(null), 750);
    setTimeout(() => router.push(navigateTo), 700);
  };

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = 1.0;
  }, []);

  const handleScroll = (id) => {
    setActiveNav(id === "top" ? "home" : id);
    if (id === "top") {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    const sectionIds = [
      "commercial",
      "v4",
      "components",
      "dual-plane",
      "showcase3d",
      "analytics",
      "journey",
      "downloads",
    ];
    const onScrollTop = () => {
      if (window.scrollY < 150)
        setActiveNav((prev) => (prev === "home" ? prev : "home"));
    };
    onScrollTop();
    window.addEventListener("scroll", onScrollTop, { passive: true });
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActiveNav(entry.target.id);
        }),
      { rootMargin: "-40% 0px -55% 0px", threshold: 0 },
    );
    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });
    return () => {
      window.removeEventListener("scroll", onScrollTop);
      observer.disconnect();
    };
  }, []);

  const navLinkClass = (id) =>
    `relative pb-1 cursor-pointer transition-colors after:absolute after:left-0 after:bottom-0 after:h-[2px] after:bg-lp-primary-container after:transition-all after:duration-300 ${activeNav === id ? "text-lp-primary font-bold after:w-full" : "text-lp-secondary hover:text-lp-primary after:w-0 hover:after:w-full"}`;

  const handleShare = async () => {
    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: "Electric Warriors - Smart Home Automation",
          text: "Check out Electric Warriors premium smart home automation switchboards and controllers!",
          url: typeof window !== "undefined" ? window.location.origin : "",
        });
      } catch (err) {
        if (err?.name === "AbortError") return;
        try {
          await copyTextToClipboard(window.location.origin);
          alert("Link copied to clipboard!");
        } catch (copyError) {
          console.error("Failed to share or copy link:", copyError);
          alert("Could not copy the link. Please copy it from the address bar.");
        }
      }
    } else if (typeof window !== "undefined") {
      try {
        await copyTextToClipboard(window.location.origin);
        alert("Link copied to clipboard!");
      } catch (err) {
        console.error("Failed to copy link:", err);
        alert("Could not copy the link. Please copy it from the address bar.");
      }
    }
  };

  return (
    <div className="vikatech-landing bg-lp-bg text-lp-on-surface font-body-md selection:bg-lp-primary-container selection:text-lp-on-primary-container min-h-screen">
      <LandingPageHeader
        activeNav={activeNav}
        activeNavClass={navLinkClass}
        cartCount={cartCount}
        cartPop={cartPop}
        cartRef={cartRef}
        cartShake={cartShake}
        handleScroll={handleScroll}
        navItems={NAV_ITEMS}
        router={router}
      />
      <DashboardTools contextOnly />
      {flyItem && (
        <span
          key={flyItem.id}
          className="lp-fly-item"
          style={{
            "--fx": `${flyItem.fromX}px`,
            "--fy": `${flyItem.fromY}px`,
            "--tx": `${flyItem.toX - flyItem.fromX}px`,
            "--ty": `${flyItem.toY - flyItem.fromY}px`,
          }}
        />
      )}
      <CursorGlow />
      <main className="pt-28 xl:pt-20 overflow-x-clip">
        <LandingHero handleScroll={handleScroll} />
        <LandingAudience router={router} handleScroll={handleScroll} />
        <LandingHardware />
        <LandingHardwareStory handleScroll={handleScroll} />
        <LandingDualPlane />
        <LandingShowcase
          activeTab3D={activeTab3D}
          setActiveTab3D={setActiveTab3D}
        />
        <LandingAnalytics videoRef={videoRef} />
        <LandingFeatureMap router={router} />
        <LandingJourney />
        <SoftwareSubscriptionSection />
        <VoiceSubscriptionSection />
        <LandingCta handleAddToCart={handleAddToCart} router={router} />
        <LandingDownloadCenter />
      </main>
      <LandingFooter
        handleScroll={handleScroll}
        handleShare={handleShare}
        router={router}
      />
      {showStorageNotice && (
        <aside className="fixed bottom-4 left-4 right-4 z-[70] mx-auto max-w-xl rounded-2xl border border-lp-outline-variant bg-lp-surface-low p-4 shadow-2xl sm:bottom-6 sm:left-6 sm:right-auto" aria-label="Browser storage notice">
          <p className="text-sm font-bold text-lp-on-surface">Your browser storage</p>
          <p className="mt-1 text-xs leading-relaxed text-lp-on-surface-variant">VikaTech uses essential browser storage for sign-in and preferences. We do not use advertising cookies. Read our <a href="/privacy-policy" className="font-bold text-lp-primary underline underline-offset-2">Privacy Policy</a>.</p>
          <button type="button" onClick={dismissStorageNotice} className="mt-3 rounded-lg bg-lp-primary-container px-4 py-2 text-xs font-bold text-lp-on-primary-container">Got it</button>
        </aside>
      )}
    </div>
  );
}
