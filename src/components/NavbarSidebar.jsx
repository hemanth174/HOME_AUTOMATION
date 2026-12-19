"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  FileText,
  HelpCircle,
} from "lucide-react";

const supportLinks = [
  { href: "/faq", label: "FAQ's", icon: HelpCircle },
  { href: "/terms", label: "Terms & Conditions", icon: FileText },
];

function SidebarLink({
  link,
  pathname,
  isClientOnline,
  handleOfflineLinkClick,
  sidebarExpanded,
  onNavigate,
  hoveredSidebarItem,
  onHoverSidebarItem,
  menuSurface = false,
}) {
  const active = pathname === link.href;
  const Icon = link.icon;
  const isCloudDisabled = !isClientOnline && link.href !== "/local";
  const selected = active && !isCloudDisabled;
  const hovered = !isCloudDisabled && hoveredSidebarItem === link.href;
  const highlighted = selected;
  const alignmentClasses = sidebarExpanded
    ? "gap-4 px-2"
    : "justify-center px-0";
  const selectedClasses = menuSurface
    ? "relative z-20 w-full rounded-6xl bg-(--sidebar-active-bg) text-(--sidebar-active-text)"
    : "relative z-20 w-full bg-transparent text-(--sidebar-active-text)";
  const hoveredClasses =
    "relative z-20 w-full rounded-2xl bg-(--sidebar-active-bg) text-(--sidebar-active-text)";
  const stateClasses = isCloudDisabled
    ? "w-full rounded-4xl cursor-not-allowed text-(--pg-muted)"
    : selected
      ? selectedClasses
      : hovered
        ? hoveredClasses
        : "w-full rounded-6xl text-(--pg-navtext) ";
  const iconClasses = highlighted || hovered
    ? `absolute ${!sidebarExpanded ? "left-[20px]" : "left-[23px]"}  top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-(--pg-brand) text-white [html[data-theme=light]_body.pg-shell_&]:!text-white`
    : isCloudDisabled
      ? "grid size-9 place-items-center rounded-xl text-(--pg-muted)"
      : "grid size-9 place-items-center rounded-xl text-(--pg-navtext) transition-colors ";

  return (
    <Link
      key={link.href}
      href={link.href}
      target={link.href === "/admin" ? "_blank" : undefined}
      rel={link.href === "/admin" ? "noopener noreferrer" : undefined}
      onClick={(event) => {
        handleOfflineLinkClick(event, link);
        if (!event.defaultPrevented) onNavigate?.();
      }}
      onPointerEnter={() => onHoverSidebarItem?.(link.href)}
      onPointerLeave={() => onHoverSidebarItem?.(null)}
      aria-current={active ? "page" : undefined}
      data-sidebar-item=""
      data-sidebar-active={selected ? "true" : undefined}
      data-sidebar-hovered={hovered ? "true" : undefined}
      data-tour-nav={link.href}
      title={!sidebarExpanded ? link.label : undefined}
      className={`group relative flex h-16 min-h-16 items-center py-1.5 text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--pg-brand) ${alignmentClasses} ${stateClasses}`}
    >
      <span className="relative z-20 grid h-14 w-9 shrink-0 place-items-center">
        <span className={iconClasses}>
          <Icon size={17} strokeWidth={2} />
        </span>
      </span>
      <div className={`relative z-20 flex min-w-0 items-center overflow-hidden transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none ${sidebarExpanded ? "w-full flex-1 opacity-100" : "w-0 flex-none opacity-0"}`}>
        <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap">
          {link.label}
        </span>
      </div>
      {isCloudDisabled && sidebarExpanded && (
        <span className="relative z-20 rounded bg-(--pg-error-faint) px-1.5 py-0.5 text-[8px] font-extrabold uppercase text-(--pg-error) border border-(--pg-error-line)">
          Offline
        </span>
      )}
    </Link>
  );
}

function SidebarSection({ label, links, ...props }) {
  return (
    <nav className="flex flex-col gap-1" aria-label={label}>
      <span className={`mb-1 h-3 overflow-hidden whitespace-nowrap px-3 text-[10px] font-bold uppercase tracking-[0.12em] text-(--pg-muted) transition-opacity duration-200 motion-reduce:transition-none ${props.sidebarExpanded ? "opacity-100" : "opacity-0"}`}>
        {label}
      </span>
      {links.map((link) => (
        <SidebarLink  key={link.href} link={link} {...props} />
      ))}
    </nav>
  );
}

export default function NavbarSidebar({
  pathname,
  links,
  manageLinks,
  isClientOnline,
  handleOfflineLinkClick,
  sidebarPinned,
  toggleSidebarPinned,
  collapseSidebar,
  timezone,
  avatarUrl,
  fullName,
  initial,
  email,
}) {
  const sidebarExpanded = sidebarPinned;
  const navSlotRef = useRef(null);
  const navContentRef = useRef(null);
  const navProbeRef = useRef(null);
  const probeMoreRef = useRef(null);
  const moreButtonRef = useRef(null);
  const morePanelRef = useRef(null);
  const [visibleCount, setVisibleCount] = useState(
    links.length + manageLinks.length + supportLinks.length,
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const [hoveredSidebarItem, setHoveredSidebarItem] = useState(null);
  const [activeIndicator, setActiveIndicator] = useState({
    top: 0,
    height: 64,
    visible: false,
    animate: false,
  });
  const hasMeasuredActiveIndicator = useRef(false);
  const [morePosition, setMorePosition] = useState({
    top: 8,
    left: 72,
    pointerTop: 20,
  });
  const totalLinks = links.length + manageLinks.length + supportLinks.length;
  const shownCount = Math.min(visibleCount, totalLinks);
  const visibleMain = links.slice(0, shownCount);
  const visibleManage = manageLinks.slice(
    0,
    Math.max(0, shownCount - links.length),
  );
  const visibleSupport = supportLinks.slice(
    0,
    Math.max(0, shownCount - links.length - manageLinks.length),
  );
  const hiddenMain = links.slice(shownCount);
  const hiddenManage = manageLinks.slice(
    Math.max(0, shownCount - links.length),
  );
  const hiddenSupport = supportLinks.slice(
    Math.max(0, shownCount - links.length - manageLinks.length),
  );
  const hiddenLinks = [...hiddenMain, ...hiddenManage, ...hiddenSupport];

  useLayoutEffect(() => {
    const slot = navSlotRef.current;
    const probe = navProbeRef.current;
    if (!slot || !probe) return undefined;
    let active = true;

    const measure = () => {
      if (!active) return;
      const items = [...probe.querySelectorAll("[data-sidebar-item]")];
      const probeTop = probe.getBoundingClientRect().top;
      const moreHeight = probeMoreRef.current?.offsetHeight || 40;
      const available = slot.clientHeight - 2;
      for (let count = items.length; count >= 0; count -= 1) {
        const lastItemBottom = count
          ? items[count - 1].getBoundingClientRect().bottom - probeTop
          : 0;
        const required =
          count === items.length
            ? lastItemBottom
          : lastItemBottom + (count ? 20 : 0) + moreHeight;
        if (required <= available || count === 0) {
          setVisibleCount((current) => (current === count ? current : count));
          break;
        }
      }
    };

    measure();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(slot);
    observer?.observe(probe);
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure);
    return () => {
      active = false;
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [sidebarExpanded, links.length, manageLinks.length]);

  useLayoutEffect(() => {
    const slot = navSlotRef.current;
    const content = navContentRef.current;
    if (!slot || !content) return undefined;
    let active = true;

    const measureActiveItem = () => {
      if (!active) return;
      const item =
        content.querySelector('[data-sidebar-active="true"]') ||
        content.querySelector('[data-sidebar-hovered="true"]');
      if (!item) {
        setActiveIndicator((current) =>
          current.visible ? { ...current, visible: false } : current,
        );
        return;
      }
      const slotRect = slot.getBoundingClientRect();
      const itemRect = item.getBoundingClientRect();
      const nextTop = itemRect.top - slotRect.top;
      const nextHeight = itemRect.height;
      setActiveIndicator((current) => {
        if (
          current.visible &&
          Math.abs(current.top - nextTop) < 0.5 &&
          Math.abs(current.height - nextHeight) < 0.5
        ) {
          return current;
        }
        const animate = hasMeasuredActiveIndicator.current;
        hasMeasuredActiveIndicator.current = true;
        return {
          top: nextTop,
          height: nextHeight,
          visible: true,
          animate,
        };
      });
    };

    measureActiveItem();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measureActiveItem)
        : null;
    observer?.observe(slot);
    observer?.observe(content);
    window.addEventListener("resize", measureActiveItem);
    return () => {
      active = false;
      observer?.disconnect();
      window.removeEventListener("resize", measureActiveItem);
    };
  }, [pathname, visibleCount, sidebarExpanded, moreOpen, hoveredSidebarItem, links.length, manageLinks.length, hiddenLinks.length]);

  useLayoutEffect(() => {
    if (!moreOpen || !hiddenLinks.length) return undefined;
    const updatePosition = () => {
      const rect = moreButtonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const panelHeight = Math.min(
        morePanelRef.current?.offsetHeight || 420,
        window.innerHeight - 16,
      );
      const buttonMiddle = rect.top + rect.height / 2;
      const top = Math.max(
        8,
        Math.min(
          buttonMiddle - panelHeight / 2,
          window.innerHeight - panelHeight - 8,
        ),
      );
      setMorePosition({
        top,
        left: Math.max(8, Math.min(rect.right + 12, window.innerWidth - 248)),
        pointerTop: Math.max(
          14,
          Math.min(buttonMiddle - top, panelHeight - 14),
        ),
      });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => window.removeEventListener("resize", updatePosition);
  }, [moreOpen, shownCount, sidebarExpanded, hiddenLinks.length]);

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onPointerDown = (event) => {
      if (
        !moreButtonRef.current?.contains(event.target) &&
        !morePanelRef.current?.contains(event.target)
      ) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setMoreOpen(false);
        moreButtonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!hiddenLinks.length) setMoreOpen(false);
  }, [hiddenLinks.length]);

  useEffect(() => setMoreOpen(false), [pathname]);

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-visible px-2.5 py-4 font-[family-name:var(--font-sora)] select-none">
      <div
        className={`flex h-11 shrink-0 items-center ${sidebarExpanded ? "justify-start px-1" : "justify-center"}`}
      >
        <Link
          href="/"
            className="flex items-center gap-1.5 rounded-xl transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--pg-brand)"
          aria-label="VikaTech home"
        >
          <span
            className={`flex h-10 items-center justify-center overflow-hidden ${sidebarExpanded ? "w-54" : "w-full"} rounded-xl bg-white`}
          >
            <img
              src={
                sidebarExpanded
                  ? "/vikatech_logo.png"
                  : "/vvikatech_logo_house.png"
              }
              alt="VikaTech"
              className={`h-full w-full ${sidebarExpanded ? "object-cover" : "object-cover p-1"}`}
            />
          </span>
        </Link>
      </div>

      <div
        ref={navSlotRef}
        className="relative mt-5 min-h-0 flex-1 overflow-visible"
      >
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 right-[-11px] top-0 z-0 rounded-l-[32px] bg-(--sidebar-active-bg) [--nav-curve:20px] ${activeIndicator.visible ? "opacity-100" : "opacity-0"} ${activeIndicator.animate ? "transition-[transform,height,opacity] duration-300 ease-out motion-reduce:transition-none" : "transition-none"} before:pointer-events-none before:absolute before:right-0 before:bottom-full before:size-5 before:bg-[radial-gradient(circle_at_top_left,transparent_calc(var(--nav-curve)_-_0.5px),var(--sidebar-active-bg)_var(--nav-curve))] before:content-[''] after:pointer-events-none after:absolute after:right-0 after:top-full after:size-5 after:bg-[radial-gradient(circle_at_bottom_left,transparent_calc(var(--nav-curve)_-_0.5px),var(--sidebar-active-bg)_var(--nav-curve))] after:content-['']`}
          style={{
            height: activeIndicator.height,
            transform: `translate3d(0, ${activeIndicator.top}px, 0)`,
          }}
        />
        <div ref={navContentRef} className="relative z-10 space-y-5">
          {visibleMain.length > 0 && (
            <SidebarSection
              label="MAIN MENU"
              links={visibleMain}
              pathname={pathname}
              isClientOnline={isClientOnline}
              handleOfflineLinkClick={handleOfflineLinkClick}
              sidebarExpanded={sidebarExpanded}
              hoveredSidebarItem={hoveredSidebarItem}
              onHoverSidebarItem={setHoveredSidebarItem}
            />
          )}
          {visibleManage.length > 0 && (
            <SidebarSection
              label="MANAGE"
              links={visibleManage}
              pathname={pathname}
              isClientOnline={isClientOnline}
              handleOfflineLinkClick={handleOfflineLinkClick}
              sidebarExpanded={sidebarExpanded}
              hoveredSidebarItem={hoveredSidebarItem}
              onHoverSidebarItem={setHoveredSidebarItem}
            />
          )}
          {visibleSupport.length > 0 && (
            <SidebarSection
              label="SUPPORT & LEGAL"
              links={visibleSupport}
              pathname={pathname}
              isClientOnline={isClientOnline}
              handleOfflineLinkClick={handleOfflineLinkClick}
              sidebarExpanded={sidebarExpanded}
              hoveredSidebarItem={hoveredSidebarItem}
              onHoverSidebarItem={setHoveredSidebarItem}
            />
          )}
          {hiddenLinks.length > 0 && (
            (() => {
              const hiddenRouteActive = hiddenLinks.some(
                (link) => link.href === pathname,
              );
              const moreSelected = hiddenRouteActive && !moreOpen;
              const moreHovered = !moreSelected && hoveredSidebarItem === "more";
              const moreHighlighted = moreSelected || moreHovered;
              const moreStateClasses = moreSelected
                ? "bg-transparent text-(--sidebar-active-text)"
                : moreHovered
                  ? "rounded-2xl bg-(--sidebar-active-bg) text-(--sidebar-active-text)"
                  : "text-(--pg-navtext) hover:bg-(--pg-faint) hover:text-(--pg-brand)";
              return (
            <button
              ref={moreButtonRef}
              type="button"
              onClick={() => setMoreOpen((open) => !open)}
              onPointerEnter={() => setHoveredSidebarItem("more")}
              onPointerLeave={() => setHoveredSidebarItem(null)}
              aria-expanded={moreOpen}
              aria-controls="desktop-sidebar-more"
              data-sidebar-more-trigger=""
              data-sidebar-active={moreSelected ? "true" : undefined}
              data-sidebar-hovered={moreHovered ? "true" : undefined}
              className={`group relative z-10 flex h-16 min-h-16 w-full items-center py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--pg-brand) ${sidebarExpanded ? "gap-4 px-2" : "justify-center"} ${moreStateClasses}`}
              title={
                !sidebarExpanded
                  ? `More pages (${hiddenLinks.length})`
                  : undefined
              }
            >
              <span className="relative z-20 grid h-14 w-9 shrink-0 place-items-center">
                <span className={`relative grid place-items-center ${moreHighlighted ? "absolute left-1/2 top-4 size-11 -translate-x-1/2 -translate-y-1/3 rounded-full bg-(--pg-brand) text-white [html[data-theme=light]_body.pg-shell_&]:!text-white" : "size-9 rounded-xl text-(--pg-navtext) transition-colors group-hover:bg-(--pg-card) group-hover:text-(--pg-brand)"}`}>
                  <Ellipsis size={18} />
                </span>
              </span>
              <span className={`relative z-20 flex min-w-0 items-center overflow-hidden transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none ${sidebarExpanded ? "w-full flex-1 opacity-100" : "w-0 flex-none opacity-0"}`}>
                <span className="whitespace-nowrap">
                  More
                  <span className="text-xs text-(--pg-muted)">
                    ({hiddenLinks.length})
                  </span>
                </span>
              </span>
            </button>
              );
            })()
          )}
        </div>

        <div
          ref={navProbeRef}
          inert
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 space-y-5 opacity-0"
        >
          <SidebarSection
            label="MAIN MENU"
            links={links}
            pathname={pathname}
            isClientOnline={isClientOnline}
            handleOfflineLinkClick={handleOfflineLinkClick}
            sidebarExpanded={sidebarExpanded}
          />
          <SidebarSection
            label="MANAGE"
            links={manageLinks}
            pathname={pathname}
            isClientOnline={isClientOnline}
            handleOfflineLinkClick={handleOfflineLinkClick}
            sidebarExpanded={sidebarExpanded}
          />
          <SidebarSection
            label="SUPPORT & LEGAL"
            links={supportLinks}
            pathname={pathname}
            isClientOnline={isClientOnline}
            handleOfflineLinkClick={handleOfflineLinkClick}
            sidebarExpanded={sidebarExpanded}
          />
          <button
            ref={probeMoreRef}
            type="button"
            tabIndex={-1}
            className="h-16 min-h-16 w-full py-2.5 text-sm font-bold"
          >
            More
          </button>
        </div>
      </div>

      {moreOpen &&
        hiddenLinks.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={morePanelRef}
            className="fixed z-[80] w-60"
            style={{ top: morePosition.top, left: morePosition.left }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -left-[6px] z-10 h-3 w-3 rotate-45 border-b border-l border-(--pg-line) bg-(--pg-side)"
              style={{ top: morePosition.pointerTop - 6 }}
            />
            <nav
              id="desktop-sidebar-more"
              aria-label="More pages"
              className="max-h-[calc(100dvh-16px)] overflow-y-auto rounded-2xl border border-(--pg-line) bg-(--pg-side) p-2 shadow-2xl"
            >
              <div className="space-y-3">
                {hiddenMain.length > 0 && (
                  <SidebarSection
                    label="MAIN MENU"
                    links={hiddenMain}
                    pathname={pathname}
                    isClientOnline={isClientOnline}
                    handleOfflineLinkClick={handleOfflineLinkClick}
                    sidebarExpanded
                    menuSurface
                    hoveredSidebarItem={hoveredSidebarItem}
                    onHoverSidebarItem={setHoveredSidebarItem}
                    onNavigate={() => setMoreOpen(false)}
                  />
                )}
                {hiddenManage.length > 0 && (
                  <SidebarSection
                    label="MANAGE"
                    links={hiddenManage}
                    pathname={pathname}
                    isClientOnline={isClientOnline}
                    handleOfflineLinkClick={handleOfflineLinkClick}
                    sidebarExpanded
                    menuSurface
                    hoveredSidebarItem={hoveredSidebarItem}
                    onHoverSidebarItem={setHoveredSidebarItem}
                    onNavigate={() => setMoreOpen(false)}
                  />
                )}
                {hiddenSupport.length > 0 && (
                  <SidebarSection
                    label="SUPPORT & LEGAL"
                    links={hiddenSupport}
                    pathname={pathname}
                    isClientOnline={isClientOnline}
                    handleOfflineLinkClick={handleOfflineLinkClick}
                    sidebarExpanded
                    menuSurface
                    hoveredSidebarItem={hoveredSidebarItem}
                    onHoverSidebarItem={setHoveredSidebarItem}
                    onNavigate={() => setMoreOpen(false)}
                  />
                )}
              </div>
            </nav>
          </div>,
          document.body,
        )}

      <div
        className={`flex shrink-0 flex-col gap-3 border-t border-(--pg-line) pt-3 ${sidebarExpanded ? "" : "items-center"}`}
      >
        <div
          className={`flex flex-col gap-0.5 px-2 ${sidebarExpanded ? "" : "hidden"}`}
        >
          <span className="text-[9px] font-extrabold uppercase tracking-wider text-(--pg-muted) block">
            Timezone
          </span>
          <span
            className="text-[10px] font-bold text-(--pg-ink) truncate"
            title={timezone}
          >
            Auto ({timezone})
          </span>
        </div>
        <Link
          href="/profile"
          aria-current={pathname === "/profile" ? "page" : undefined}
          className={`flex items-center gap-3 p-2 rounded-xl border transition-colors ${pathname === "/profile" ? "border-(--pg-brand-line) bg-(--pg-brand-faint)" : "border-(--pg-line) bg-(--pg-card) hover:border-(--pg-brand-line) hover:bg-(--pg-brand-faint)"}`}
        >
          <div className="w-8 h-8 rounded-full border border-(--pg-line) bg-(--pg-brand-faint) flex items-center justify-center text-xs font-black text-(--pg-brand) overflow-hidden shrink-0">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={fullName}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span>{initial}</span>
            )}
          </div>
          <div
            className={`flex flex-col min-w-0 flex-1 ${sidebarExpanded ? "" : "hidden"}`}
          >
            <span className="text-xs font-black text-(--pg-ink) truncate leading-none mb-1">
              {fullName}
            </span>
            <span className="text-[10px] text-(--pg-muted) truncate leading-none">
              {email}
            </span>
          </div>
        </Link>
      </div>

      <button
        type="button"
        onClick={() => {
          if (sidebarPinned) collapseSidebar();
          else toggleSidebarPinned();
        }}
        title={sidebarPinned ? "Unpin sidebar" : "Pin sidebar"}
        aria-label={sidebarPinned ? "Unpin and collapse sidebar" : "Pin sidebar"}
        aria-expanded={sidebarPinned}
        aria-pressed={sidebarPinned}
        className="absolute right-[-16px] top-1/2 z-[60] grid size-8 -translate-y-1/2 place-items-center rounded-full border border-(--pg-line) bg-(--pg-card) text-(--pg-ink) shadow-[0_2px_10px_rgba(0,0,0,.12)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--pg-brand) hover:bg-(--pg-faint) hover:text-(--pg-brand) lg:border-(--sidebar-active-text) lg:bg-(--sidebar-active-text) lg:text-(--sidebar-active-bg) lg:hover:border-(--sidebar-active-bg) lg:hover:bg-(--sidebar-active-bg) lg:hover:text-(--sidebar-active-text)"
      >
        {sidebarPinned ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
    </div>
  );
}
