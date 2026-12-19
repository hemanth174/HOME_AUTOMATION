"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronDown,
  Cpu,
  ExternalLink,
  Headset,
  Inbox,
  MessageSquareText,
  MoreHorizontal,
  Package,
  Radio,
  RefreshCw,
  Sparkles,
  UserCheck,
  Users,
  Video,
  X,
  Copy,
  Check,
} from "lucide-react";
import ThemeToggle from "@/components/ThemeToggle";
import { copyTextToClipboard } from "@/lib/clipboard";

const tabIcons = {
  orders: Inbox,
  users: UserCheck,
  support: Headset,
  feedback: MessageSquareText,
  meetings: Video,
  hardware: Cpu,
  "mqtt-server": Radio,
  subscriptions: Sparkles,
  "software-plans": Package,
  staff: Users,
};

export default function AdminNavigation({
  tab,
  setTab,
  can,
  isMainAdmin,
  pendingCount,
  ordersCount,
  activeMeeting,
  meetingPromptOpen,
  onDismissMeetingPrompt,
  onRefresh,
  refreshing,
  mobileSheetOpen,
  setMobileSheetOpen,
}) {
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const touchStartY = useRef(null);

  const items = useMemo(
    () => [
      ...(can("orders_view")
        ? [
            {
              id: "orders",
              label: isMainAdmin ? "Order pipeline" : "Order summaries",
              count: ordersCount,
            },
          ]
        : []),
      ...(can("approvals")
        ? [
            {
              id: "users",
              label: "User approvals",
              count: pendingCount || null,
            },
          ]
        : []),
      ...(can("support") ? [{ id: "support", label: "Support tickets" }] : []),
      ...(can("support") ? [{ id: "feedback", label: "Feedback" }] : []),
      ...(can("meetings")
        ? [{ id: "meetings", label: "Project meetings" }]
        : []),
      ...(can("hardware") ? [{ id: "hardware", label: "Hardware fleet" }] : []),
      ...(can("mqtt") ? [{ id: "mqtt-server", label: "MQTT server" }] : []),
      ...(can("voice_plans")
        ? [{ id: "subscriptions", label: "Voice plans" }]
        : []),
      ...(can("software_plans")
        ? [{ id: "software-plans", label: "Software plans" }]
        : []),
      { id: "staff", label: "Admin team" },
    ],
    [can, isMainAdmin, ordersCount, pendingCount],
  );

  const quickItems = useMemo(() => {
    const priority = ["orders", "meetings", "support", "users", "hardware"];
    return priority
      .map((id) => items.find((item) => item.id === id))
      .filter(Boolean)
      .slice(0, 3);
  }, [items]);
  const extraItems = items.filter(
    (item) => !quickItems.some((quick) => quick.id === item.id),
  );
  const isMoreActive = extraItems.some((item) => item.id === tab);
  const showMeetingPrompt = Boolean(activeMeeting && meetingPromptOpen);

  useEffect(() => {
    if (!mobileSheetOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMobileSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileSheetOpen, setMobileSheetOpen]);

  const selectTab = (id) => {
    setTab(id);
    setMobileSheetOpen(false);
  };

  const copyLink = async () => {
    if (!activeMeeting?.url) return;
    try {
      await copyTextToClipboard(activeMeeting.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const renderMeetingPrompt = (compact = false) =>
    activeMeeting && meetingPromptOpen ? (
      <section
        className={`rounded-2xl border border-emerald-500/30 bg-emerald-500/[.07] ${compact ? "p-3.5" : "p-4"}`}
        aria-label="Active meeting prompt"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[.16em] text-emerald-700 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />{" "}
              VikaTech call is ready
            </p>
            <h3 className="mt-1.5 line-clamp-2 text-xs font-black leading-5 text-text">
              {activeMeeting.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onDismissMeetingPrompt}
            aria-label="Close meeting prompt"
            className="shrink-0 rounded-lg p-1 text-text-muted hover:bg-card hover:text-text"
          >
            <X size={14} />
          </button>
        </div>
        <p className="mt-1.5 truncate font-mono text-[9px] text-text-muted">
          {activeMeeting.url.replace(/^https:\/\//, "")}
        </p>
        <div className="mt-3 flex gap-2">
          <a
            href={activeMeeting.url}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-2 text-[10px] font-black text-white hover:bg-emerald-700"
          >
            <ExternalLink size={12} /> Open call
          </a>
          <button
            type="button"
            onClick={() => void copyLink()}
            aria-label="Copy meeting link"
            className="inline-flex min-h-9 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-text-muted hover:text-text"
          >
            {copied ? (
              <Check size={13} className="text-emerald-600" />
            ) : (
              <Copy size={13} />
            )}
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            selectTab("meetings");
            onDismissMeetingPrompt();
          }}
          className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-text-muted hover:text-text"
        >
          Open meeting panel <ChevronDown size={12} className="-rotate-90" />
        </button>
      </section>
    ) : null;

  const renderTabButton = (item, mobile = false) => {
    const Icon = tabIcons[item.id] || Inbox;
    const active = tab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => selectTab(item.id)}
        aria-current={active ? "page" : undefined}
        className={
          mobile
            ? `flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[9px] font-black transition ${active ? "bg-accent/10 text-accent" : "text-text-muted hover:bg-background hover:text-text"}`
            : `flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-xs transition ${active ? "border border-accent/20 bg-accent/10 font-black text-accent" : "font-bold text-text-muted hover:bg-background hover:text-text"}`
        }
      >
        <span className="relative flex shrink-0 items-center justify-center">
          <Icon size={mobile ? 18 : 16} />
          {item.count > 0 && item.id !== "orders" && (
            <span className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-black text-white">
              {item.count}
            </span>
          )}
        </span>
        <span
          className={mobile ? "max-w-full truncate" : "min-w-0 flex-1 truncate"}
        >
          {mobile && item.id === "meetings"
            ? "Calls"
            : mobile && item.id === "orders"
              ? "Orders"
              : mobile && item.id === "support"
                ? "Support"
                : mobile
                  ? item.label.replace("User ", "")
                  : item.label}
        </span>
        {!mobile && item.id === "orders" && (
          <span className="rounded-full bg-card px-2 py-0.5 text-[9px] font-black text-text-muted">
            {ordersCount}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden w-[17.5rem] flex-col border-r border-border bg-card/95 px-4 py-5 text-text shadow-2xl shadow-black/[.06] backdrop-blur-xl lg:flex"
        aria-label="Admin sidebar"
      >
        <div className="flex items-center gap-3 px-2">
          {/* <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-accent/25 bg-accent/10 text-accent"> */}
            {/* <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" /> */} <img className="h-[4vh] rounded" src={'./icon-192.png'} />
          {/* </span> */}
          <div className="min-w-0">
            <p className="truncate text-[10px] font-black uppercase tracking-[.18em] text-accent">
              VikaTech
            </p>
            <p className="mt-0.5 text-xs font-black">Operations Console</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2">
          <span className="text-[10px] font-bold text-text-muted">
            Admin access
          </span>
          <span
            className={`rounded-full border px-2 py-1 text-[9px] font-black ${isMainAdmin ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300" : "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300"}`}
          >
            {isMainAdmin ? "Main admin" : "Sub admin"}
          </span>
        </div>

        <nav
          aria-label="Admin navigation"
          className="mt-5 min-h-0 flex-1 space-y-1 overflow-y-auto pb-2"
        >
          <p className="mb-2 px-3 text-[9px] font-black uppercase tracking-[.18em] text-text-muted">
            Workspace
          </p>
          {items.map((item) => renderTabButton(item))}
        </nav>
        <div className="space-y-2 border-t border-border pt-4">
          <div className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2">
            <span className="text-[10px] font-bold text-text-muted">
              Appearance
            </span>
            <ThemeToggle variant="switch" />
          </div>
          <button
            type="button"
            onClick={() => onRefresh()}
            disabled={refreshing}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-xs font-black text-text transition hover:border-accent/50 disabled:opacity-50"
          >
            <RefreshCw
              size={14}
              className={refreshing ? "animate-spin text-accent" : ""}
            />{" "}
            {refreshing ? "Refreshing…" : "Refresh admin data"}
          </button>
          <Link
            href="/"
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl px-3 text-xs font-bold text-text-muted transition hover:bg-background hover:text-text"
          >
            <ArrowLeft size={14} /> Back to VikaTech
          </Link>
        </div>
      </aside>

      {showMeetingPrompt && (
        <div
          className="fixed inset-0 z-[70] hidden bg-black/45 backdrop-blur-sm lg:flex lg:justify-end"
          role="presentation"
          onClick={onDismissMeetingPrompt}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Meeting ready to join"
            className="h-full w-full max-w-md overflow-y-auto border-l border-border bg-card p-5 text-text shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[.18em] text-emerald-600 dark:text-emerald-300">
                  Meeting invitation
                </p>
                <h2 className="mt-1 text-lg font-black">Ready to join?</h2>
              </div>
              <button
                type="button"
                onClick={onDismissMeetingPrompt}
                aria-label="Close meeting invitation"
                className="rounded-xl border border-border p-2 text-text-muted hover:text-text"
              >
                <X size={16} />
              </button>
            </div>
            {renderMeetingPrompt()}
            <p className="mt-4 text-xs leading-5 text-text-muted">
              Your microphone and camera stay off until you join from the
              meeting panel.
            </p>
          </section>
        </div>
      )}

      <nav
        className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-card/95 px-2 pt-2 shadow-[0_-12px_35px_rgba(0,0,0,.12)] backdrop-blur-xl lg:hidden"
        style={{ paddingBottom: "max(.5rem, env(safe-area-inset-bottom))" }}
        aria-label="Admin bottom navigation"
      >
        <div className="mx-auto grid max-w-xl grid-cols-4 gap-1">
          {quickItems.map((item) => renderTabButton(item, true))}
          {extraItems.length > 0 && (
            <button
              type="button"
              onClick={() => setMobileSheetOpen(true)}
              aria-expanded={mobileSheetOpen}
              className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[9px] font-black transition ${isMoreActive || mobileSheetOpen ? "bg-accent/10 text-accent" : "text-text-muted hover:bg-background hover:text-text"}`}
            >
              <MoreHorizontal size={18} />
              <span>More</span>
            </button>
          )}
          {!extraItems.length && quickItems.length < 4 && (
            <span aria-hidden="true" />
          )}
        </div>
      </nav>

      {mobileSheetOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-end bg-black/55 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileSheetOpen(false)}
          role="presentation"
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="More admin navigation"
            data-mobile-sheet="1"
            data-mobile-sheet-dragging={dragging ? "1" : "0"}
            className="max-h-[86dvh] w-full overflow-y-auto rounded-t-[1.75rem] border border-border bg-card px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 text-text shadow-2xl animate-slide-up"
            onClick={(event) => event.stopPropagation()}
          >
            <div
              className="mx-auto mb-3 flex w-fit flex-col items-center gap-1.5 touch-none"
              data-sheet-handle="1"
              onTouchStart={(event) => {
                touchStartY.current = event.touches[0]?.clientY ?? null;
                setDragging(true);
              }}
              onTouchEnd={(event) => {
                const endY = event.changedTouches[0]?.clientY;
                if (
                  touchStartY.current !== null &&
                  endY - touchStartY.current > 70
                )
                  setMobileSheetOpen(false);
                touchStartY.current = null;
                setDragging(false);
              }}
            >
              <span className="h-1.5 w-12 rounded-full bg-border" />
              <span className="text-[9px] font-black uppercase tracking-[.16em] text-text-muted">
                Drag down to close
              </span>
            </div>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[.18em] text-accent">
                  Navigation
                </p>
                <p className="mt-0.5 text-sm font-black">Admin workspace</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                aria-label="Close navigation"
                className="rounded-xl border border-border p-2 text-text-muted hover:text-text"
              >
                <X size={16} />
              </button>
            </div>
            {showMeetingPrompt && (
              <div className="mb-4">{renderMeetingPrompt()}</div>
            )}
            <nav
              className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
              aria-label="More admin tabs"
            >
              {extraItems.map((item) => renderTabButton(item))}
            </nav>
            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-4">
              <div className="flex min-h-11 items-center justify-between rounded-xl border border-border bg-background px-3">
                <span className="text-[10px] font-bold text-text-muted">
                  Theme
                </span>
                <ThemeToggle variant="switch" />
              </div>
              <button
                type="button"
                onClick={() => onRefresh()}
                disabled={refreshing}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 text-[10px] font-black disabled:opacity-50"
              >
                <RefreshCw
                  size={13}
                  className={refreshing ? "animate-spin" : ""}
                />{" "}
                Refresh
              </button>
              <Link
                href="/"
                onClick={() => setMobileSheetOpen(false)}
                className="col-span-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl text-xs font-bold text-text-muted hover:bg-background hover:text-text"
              >
                <ArrowLeft size={14} /> Back to VikaTech
              </Link>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
