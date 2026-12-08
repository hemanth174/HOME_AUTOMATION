"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { LANDING_LINKS } from "./landing/constants";

const HEADER_TOP_THRESHOLD = 48;
const HEADER_FLOAT_THRESHOLD = 96;
const HEADER_HIDE_THRESHOLD = 190;
const SCROLL_DIRECTION_THRESHOLD = 20;

export default function LandingHeader({
  headerRef,
  introVisible,
  menuOpen,
  setMenuOpen,
}) {
  const [isFloating, setIsFloating] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [activeSection, setActiveSection] = useState("");
  const focusWithinHeader = useRef(false);

  useEffect(() => {
    const header = headerRef?.current;
    if (!header) return undefined;

    if (introVisible) {
      setIsFloating(false);
      setIsHidden(false);
      return undefined;
    }

    let lastY = Math.max(window.scrollY, 0);
    let direction = 0;
    let directionTravel = 0;
    let animationFrame = 0;

    const updateScrollState = () => {
      animationFrame = 0;
      const y = Math.max(window.scrollY, 0);
      setIsFloating((current) =>
        y >= HEADER_FLOAT_THRESHOLD
          ? true
          : y <= HEADER_TOP_THRESHOLD
            ? false
            : current,
      );

      if (y <= HEADER_TOP_THRESHOLD) {
        setIsHidden(false);
        lastY = y;
        direction = 0;
        directionTravel = 0;
        return;
      }

      if (
        menuOpen ||
        focusWithinHeader.current ||
        header.contains(document.activeElement)
      ) {
        setIsHidden(false);
        lastY = y;
        direction = 0;
        directionTravel = 0;
        return;
      }

      const delta = y - lastY;
      lastY = y;
      if (Math.abs(delta) < 1) return;

      const nextDirection = Math.sign(delta);
      if (nextDirection !== direction) {
        direction = nextDirection;
        directionTravel = 0;
      }
      directionTravel += Math.abs(delta);
      if (directionTravel < SCROLL_DIRECTION_THRESHOLD) return;
      directionTravel = 0;

      if (nextDirection < 0) {
        setIsHidden(false);
      } else if (y >= HEADER_HIDE_THRESHOLD) {
        setIsHidden(true);
      } else if (y <= HEADER_HIDE_THRESHOLD - 40) {
        setIsHidden(false);
      }
    };

    const scheduleScrollUpdate = () => {
      if (!animationFrame) {
        animationFrame = window.requestAnimationFrame(updateScrollState);
      }
    };
    const revealForFocus = () => setIsHidden(false);

    if (menuOpen) setIsHidden(false);
    scheduleScrollUpdate();
    window.addEventListener("scroll", scheduleScrollUpdate, { passive: true });
    window.addEventListener("resize", scheduleScrollUpdate, { passive: true });
    header.addEventListener("focusin", revealForFocus);

    return () => {
      window.removeEventListener("scroll", scheduleScrollUpdate);
      window.removeEventListener("resize", scheduleScrollUpdate);
      header.removeEventListener("focusin", revealForFocus);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [headerRef, introVisible, menuOpen]);

  useEffect(() => {
    if (introVisible || typeof IntersectionObserver === "undefined") {
      setActiveSection("");
      return undefined;
    }

    const sections = LANDING_LINKS.filter((link) => link.href.startsWith("#"))
      .map((link) => document.getElementById(link.href.slice(1)))
      .filter(Boolean);
    if (!sections.length) return undefined;

    const visibleSections = new Set();
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) visibleSections.add(entry.target);
          else visibleSections.delete(entry.target);
        });

        const referenceY = window.innerHeight * 0.18;
        const current = [...visibleSections].sort(
          (a, b) =>
            Math.abs(a.getBoundingClientRect().top - referenceY) -
            Math.abs(b.getBoundingClientRect().top - referenceY),
        )[0];

        if (current) setActiveSection(current.id);
        else if (window.scrollY <= HEADER_TOP_THRESHOLD) setActiveSection("");
      },
      { rootMargin: "-18% 0px -68% 0px", threshold: 0 },
    );

    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [introVisible]);

  const handleNavigationClick = (event, href) => {
    setMenuOpen(false);
    if (
      !href.startsWith("#") ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    const target = document.getElementById(href.slice(1));
    if (!target) return;

    event.preventDefault();
    if (window.location.hash !== href) {
      window.history.pushState(window.history.state, "", href);
    }

    const headerBottom = headerRef.current?.getBoundingClientRect().bottom ?? 0;
    const scrollTop = Math.max(
      0,
      window.scrollY +
        target.getBoundingClientRect().top -
        Math.max(headerBottom, 0) -
        16,
    );
    const reduceMotion = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    window.scrollTo({
      top: scrollTop,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  const headerClassName = [
    "vt-header !fixed !left-0 !right-0 !z-[110]",
    "transition-[width,height,padding,margin,border-radius,top,transform,opacity,background-color,border-color,box-shadow,backdrop-filter] duration-[450ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:!transition-none",
    isFloating
      ? "!top-[max(12px,env(safe-area-inset-top))] !mx-auto !w-[calc(100%-32px)] max-[860px]:!w-[calc(100%-24px)] !max-w-[1160px] max-[860px]:!max-w-none !h-[68px] !px-5 max-[860px]:!px-4 !rounded-[22px] !border !border-solid !backdrop-blur-[18px]"
      : "!top-0 !mx-0 !w-full !max-w-none !h-[78px] max-[860px]:!h-[68px] !px-[clamp(22px,4vw,68px)] max-[860px]:!px-[22px] max-[680px]:!px-[18px] !rounded-none !border-0 !shadow-none !backdrop-blur-none",
    isFloating
      ? "!bg-white/80 !border-[#193454]/10 !shadow-[0_10px_36px_rgba(31,58,105,0.12)]"
      : "",
    isHidden && !menuOpen
      ? "-translate-y-[calc(100%+16px)] !opacity-0 !pointer-events-none !duration-[320ms]"
      : "translate-y-0 !opacity-100",
  ]
    .filter(Boolean)
    .join(" ");

  const navClassName = [
    "vt-nav",
    menuOpen ? "is-open" : "",
    "max-[860px]:!flex max-[860px]:!origin-top max-[860px]:!transition-[opacity,transform,visibility] max-[860px]:!duration-[300ms] max-[860px]:!ease-[cubic-bezier(0.22,1,0.36,1)] max-[860px]:transition-discrete",
    menuOpen
      ? "max-[860px]:!visible max-[860px]:!translate-y-0 max-[860px]:!opacity-100 max-[860px]:!pointer-events-auto"
      : "max-[860px]:!invisible max-[860px]:!translate-y-2 max-[860px]:!opacity-0 max-[860px]:!pointer-events-none",
    "max-[860px]:!border max-[860px]:!border-[#193454]/10 max-[860px]:!bg-white",
  ]
    .filter(Boolean)
    .join(" ");

  const hidden = isHidden && !menuOpen;

  return (
    <>
      <div aria-hidden="true" className="h-[78px] max-[860px]:h-[68px]" />
      <header
        ref={headerRef}
        className={headerClassName}
        data-scroll-state={
          introVisible
            ? "intro"
            : hidden
              ? "hidden"
              : isFloating
                ? "floating"
                : "top"
        }
        aria-hidden={hidden ? "true" : undefined}
        inert={introVisible || hidden}
        onFocusCapture={() => {
          focusWithinHeader.current = true;
          setIsHidden(false);
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            focusWithinHeader.current = false;
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setMenuOpen(false);
        }}
      >
        <a className="vt-brand" aria-label="VikaTech home">
          <img src="/vikatech_logo.png" alt="VikaTech" />
        </a>
        <nav
          id="vikatech-primary-navigation"
          className={navClassName}
          aria-label="Main navigation"
        >
          {LANDING_LINKS.map((link) => {
            const sectionId = link.href.startsWith("#")
              ? link.href.slice(1)
              : "";
            const isActive = Boolean(sectionId && activeSection === sectionId);

            return (
              <a
                key={link.href}
                href={link.href}
                aria-current={isActive ? "location" : undefined}
                className="group relative"
                onClick={(event) => handleNavigationClick(event, link.href)}
              >
                {link.label}
                {sectionId && (
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 bottom-1 h-px origin-left bg-current transition-transform duration-300 ease-out group-hover:scale-x-100 group-focus-visible:scale-x-100 ${isActive ? "scale-x-100" : "scale-x-0"}`}
                  />
                )}
              </a>
            );
          })}
          <a
            className="vt-mobile-contact"
            href="/contact-sales"
            onClick={() => setMenuOpen(false)}
          >
            Talk to us <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </nav>
        <div className="vt-header-actions">
          <a className="vt-signin" href="/login">
            Sign in
          </a>
          <a className="vt-header-cta group" href="/contact-sales">
            Get in touch
            <ArrowUpRight
              className="transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              size={16}
              aria-hidden="true"
            />
          </a>
        </div>
        <button
          className="vt-menu-button transition-transform duration-300 hover:scale-105 active:scale-95"
          type="button"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          aria-controls="vikatech-primary-navigation"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={23} /> : <Menu size={23} />}
        </button>
      </header>
    </>
  );
}
