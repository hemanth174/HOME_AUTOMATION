"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Inbox, MessageSquareText, RefreshCw, RotateCcw, Star } from "lucide-react";

const KIND_LABELS = {
  idea: "An idea",
  issue: "Something went wrong",
  praise: "Something they like",
  other: "Something else",
};

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleString();
}

async function fetchFeedback(accessToken, signal) {
  const response = await fetch("/api/admin/feedback", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal,
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not load feedback.");
  return result.feedback || [];
}

export default function AdminFeedback({ accessToken }) {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState("new");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (!accessToken) return;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      setItems(await fetchFeedback(accessToken));
      setError("");
    } catch (failure) {
      setError(failure.message || "Could not load feedback.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [accessToken]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    fetchFeedback(accessToken, controller.signal)
      .then((feedback) => { if (active) setItems(feedback); })
      .catch((failure) => { if (active && !controller.signal.aborted) setError(failure.message || "Could not load feedback."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [accessToken]);

  const counts = useMemo(() => ({
    all: items.length,
    new: items.filter((item) => item.status === "new").length,
    reviewed: items.filter((item) => item.status === "reviewed").length,
  }), [items]);
  const visibleItems = filter === "all" ? items : items.filter((item) => item.status === filter);

  async function setStatus(item, status) {
    if (!accessToken || busyId) return;
    setBusyId(item.id);
    setError("");
    try {
      const response = await fetch("/api/admin/feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ id: item.id, status }),
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update feedback.");
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, ...result.feedback } : entry));
    } catch (failure) {
      setError(failure.message || "Could not update feedback.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-5 text-text">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-black sm:text-2xl"><MessageSquareText size={22} className="text-accent" aria-hidden="true" /> Product feedback</h2>
          <p className="mt-1 text-xs font-medium text-text-muted">Review notes sent from the in-app feedback page.</p>
        </div>
        <button type="button" onClick={() => load(true)} disabled={refreshing || loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-bold transition-colors hover:border-accent/50 disabled:opacity-50"><RefreshCw size={14} className={refreshing ? "animate-spin" : ""} aria-hidden="true" /> Refresh</button>
      </header>

      <nav aria-label="Filter feedback" className="flex flex-wrap gap-2 border-b border-border pb-4">
        {[["new", "Needs review"], ["all", "All feedback"], ["reviewed", "Reviewed"]].map(([value, label]) => (
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${filter === value ? "border-accent/40 bg-accent-bg text-text" : "border-border text-text-muted hover:text-text"}`}>
            {label}<span className="tabular-nums text-[10px] text-text-muted">{counts[value]}</span>
          </button>
        ))}
      </nav>

      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-600 dark:text-red-300">{error}</p>}
      {loading ? <p className="py-12 text-center text-sm text-text-muted">Loading feedback…</p> : visibleItems.length ? (
        <div className="divide-y divide-border border-y border-border">
          {visibleItems.map((item) => (
            <article key={item.id} className="grid gap-4 py-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:py-6">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-bg px-2.5 py-1 text-[11px] font-black text-text"><Star size={13} fill="currentColor" aria-hidden="true" /> {item.rating}/5</span>
                  <span className="rounded-full border border-border px-2.5 py-1 text-[10px] font-bold text-text-muted">{KIND_LABELS[item.kind] || "Feedback"}</span>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-black ${item.status === "reviewed" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-amber-500/10 text-amber-700 dark:text-amber-300"}`}>{item.status === "reviewed" ? "Reviewed" : "Needs review"}</span>
                </div>
                <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6 text-text">{item.message}</p>
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[11px] leading-5 text-text-muted">
                  <span>{item.user_email}</span>
                  <span>{formatDate(item.created_at)}</span>
                  <span className="font-mono">From {item.page_path}</span>
                </div>
                {item.reviewed_at && <p className="mt-1 text-[10px] text-text-muted">Reviewed {formatDate(item.reviewed_at)}{item.reviewed_by ? ` by ${item.reviewed_by}` : ""}</p>}
              </div>
              <button type="button" onClick={() => setStatus(item, item.status === "reviewed" ? "new" : "reviewed")} disabled={busyId === item.id || Boolean(busyId)} className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 ${item.status === "reviewed" ? "border-border text-text-muted hover:text-text" : "border-emerald-500/40 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"}`}>
                {item.status === "reviewed" ? <RotateCcw size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                {busyId === item.id ? "Saving…" : item.status === "reviewed" ? "Reopen" : "Mark reviewed"}
              </button>
            </article>
          ))}
        </div>
      ) : (
        <div className="border-y border-border py-14 text-center">
          <Inbox size={26} className="mx-auto text-text-muted" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-black">{items.length ? "No feedback in this view" : "No feedback yet"}</h3>
          <p className="mt-1 text-xs leading-5 text-text-muted">New notes from the feedback page will show up here.</p>
        </div>
      )}
    </section>
  );
}
