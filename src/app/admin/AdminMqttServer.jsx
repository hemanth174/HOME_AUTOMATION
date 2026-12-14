"use client";

import AppSelect from '@/components/AppSelect';
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Clock3, ExternalLink, LoaderCircle, Play, Radio, RefreshCw, Server, Square, X } from "lucide-react";
import { showAdminToast } from '@/lib/adminToast';

function localTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

const LOGS_SITE_URL = 'https://vikatech-server-logs.vercel.app/';

function ownerForAdminEmail(email) {
  const normalized = (email || '').trim().toLowerCase();
  if (normalized === 'ramasaiahemanth@gmail.com') return 'hemanth';
  if (normalized === 'lrvkausthubh@gmail.com') return 'lrv';
  return null;
}

export default function AdminMqttServer({ accessToken = "", adminEmail = "" }) {
  const [snapshot, setSnapshot] = useState(null);
  const [schedules, setSchedules] = useState([]);
  const [scheduleAction, setScheduleAction] = useState("start");
  const [scheduleOwner, setScheduleOwner] = useState(() => ownerForAdminEmail(adminEmail) || "hemanth");
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toLocaleDateString("en-CA"));
  const [scheduleTime, setScheduleTime] = useState(() => { const now = new Date(); return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`; });
  const [busy, setBusy] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [schedulesLoading, setSchedulesLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const headers = useMemo(() => ({ Authorization: `Bearer ${accessToken}` }), [accessToken]);
  const loadState = useCallback(async (quiet = false) => {
    if (!accessToken) return;
    if (!quiet) setRefreshing(true);
    try {
      const response = await fetch("/api/admin/mqtt-control", { headers, cache: "no-store" });
      const data = await response.json();
      if (data?.configured === false) setSnapshot(data);
      if (!response.ok) throw new Error(data.error || "Could not read the MQTT lease.");
      setSnapshot(data);
      setLoadError("");
    } catch (loadError) {
      setLoadError(loadError.message || "Could not read the MQTT lease.");
      if (!quiet) showAdminToast(loadError.message || "Could not read the MQTT lease.", 'error');
    } finally {
      if (!quiet) setRefreshing(false);
    }
  }, [accessToken, headers]);

  const loadSchedules = useCallback(async (quiet = false) => {
    if (!accessToken) {
      setSchedulesLoading(false);
      return;
    }
    if (!quiet) setSchedulesLoading(true);
    try {
      const response = await fetch("/api/admin/mqtt-schedules", { headers, cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load scheduled starts.");
      setSchedules(data.schedules || []);
    } catch (loadError) {
      if (!quiet) showAdminToast(loadError.message || "Could not load scheduled starts.", 'error');
    } finally {
      if (!quiet) setSchedulesLoading(false);
    }
  }, [accessToken, headers]);

  useEffect(() => {
    void loadState();
    void loadSchedules();
    const stateTimer = window.setInterval(() => void loadState(true), 5000);
    const scheduleTimer = window.setInterval(() => void loadSchedules(true), 30000);
    return () => { window.clearInterval(stateTimer); window.clearInterval(scheduleTimer); };
  }, [loadState, loadSchedules]);

  const act = async (action, owner) => {
    const key = owner ? `${action}-${owner}` : action;
    setBusy(key);
    try {
      const response = await fetch("/api/admin/mqtt-control", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ action, owner }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The MQTT request failed.");
      showAdminToast(data.message || "Request accepted.", 'success');
      await loadState(true);
    } catch (actionError) {
      showAdminToast(actionError.message || "The MQTT request failed.", 'error');
      await loadState(true);
    } finally {
      setBusy("");
    }
  };

  const reviewRequest = async (requestId, decision) => {
    setBusy(`${decision}-${requestId}`);
    try {
      const response = await fetch("/api/admin/mqtt-control", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ action: decision, requestId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The approval update failed.");
      showAdminToast(data.message || "Approval updated.", 'success');
      await Promise.all([loadState(true), loadSchedules(true)]);
    } catch (reviewError) {
      showAdminToast(reviewError.message || "The approval update failed.", 'error');
      await loadState(true);
    } finally {
      setBusy("");
    }
  };

  const scheduleStart = async (event) => {
    event.preventDefault();
    setBusy("schedule");
    try {
      const scheduledAt = new Date(`${scheduleDate}T${scheduleTime}`);
      if (Number.isNaN(scheduledAt.getTime())) throw new Error("Enter a valid date and time.");
      const response = await fetch("/api/admin/mqtt-schedules", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ action: scheduleAction, owner: scheduleAction === "start" ? scheduleOwner : null, scheduledAt: scheduledAt.toISOString() }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not schedule the MQTT action.");
      showAdminToast(`${data.message}${scheduleAction === "start" ? ` It runs only if ${scheduleOwner}’s laptop controller is online at that time.` : " It runs when the target owner’s controller is online."}`, 'success');
      await loadSchedules();
    } catch (scheduleError) { showAdminToast(scheduleError.message || "Could not schedule the MQTT action.", 'error'); }
    finally { setBusy(""); }
  };

  const cancelSchedule = async (id) => {
    setBusy(`cancel-${id}`);
    try {
      const response = await fetch("/api/admin/mqtt-schedules", { method: "DELETE", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not cancel the scheduled action.");
      showAdminToast(data.message, 'success'); await loadSchedules();
    } catch (cancelError) { showAdminToast(cancelError.message || "Could not cancel the scheduled start.", 'error'); }
    finally { setBusy(""); }
  };

  const state = snapshot?.state;
  const requests = snapshot?.requests || [];
  const pendingStartRequest = requests.find((request) => request.action === "start");
  const pendingStopRequest = requests.find((request) => request.action === "stop");
  const pendingDirectRequest = requests.find((request) => !request.schedule_id);
  const activeLease = Boolean(state?.is_mqtt_on && state?.lease_until && new Date(state.lease_until).getTime() > Date.now());
  const currentAdminOwner = ownerForAdminEmail(adminEmail);
  const currentAdminOwnsServer = Boolean(currentAdminOwner && currentAdminOwner === state?.owner_name && state?.desired_run);
  const waitingForApprovedStart = Boolean(state?.desired_run && !activeLease);
  const approvalPending = Boolean(pendingStartRequest || (pendingStopRequest && !waitingForApprovedStart));
  const serverLabel = activeLease
    ? state?.server_started_at ? "Server is running" : "Docker stack is starting"
    : pendingStartRequest ? "Waiting for start approval"
    : waitingForApprovedStart ? "Start approved — waiting for laptop"
    : pendingStopRequest ? "Waiting for stop approval"
    : "Server stopped";
  const serviceRows = state?.runtime_details?.services || [];

  return (
    <section className="space-y-5" aria-labelledby="mqtt-server-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="mqtt-server-heading" className="text-xl font-black tracking-tight text-text sm:text-2xl">MQTT server</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-text-muted">One laptop holds the database lease at a time. The current owner can stop its own server; another admin needs the owner’s approval to stop it.</p>
        </div>
        <div className="flex flex-wrap gap-2 self-start sm:self-auto">
          <a href={LOGS_SITE_URL} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3 text-xs font-black text-accent hover:bg-accent/15">
            <ExternalLink size={14} /> Server logs
          </a>
          <button type="button" onClick={() => { void loadState(); void loadSchedules(); }} disabled={refreshing} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-black text-text hover:border-accent/60 disabled:opacity-50">
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>


      {!snapshot && refreshing ? (
        <div role="status" className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card p-6 text-center text-sm font-semibold text-text-muted">
          <LoaderCircle size={26} className="animate-spin text-accent" />
          <span>Loading MQTT server status…</span>
        </div>
      ) : !snapshot?.configured ? (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm font-semibold text-text">
          <p>{loadError || "Configure the MQTT discovery project credentials on the VikaTech server, then reload this page."}</p>
          <p className="mt-2 text-xs font-medium text-text-muted">After changing <code className="rounded bg-background px-1.5 py-0.5">.env.local</code>, stop and restart the Next.js server. Environment variables are read only when the server starts.</p>
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(280px,.7fr)]">
            <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className={`flex h-11 w-11 items-center justify-center rounded-xl border ${activeLease ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500" : "border-border bg-card-alt text-text-muted"}`}><Radio size={20} /></span>
                  <div>
                    <h3 className="text-base font-black text-text">{serverLabel}</h3>
                    <p className="mt-0.5 text-[11px] font-semibold text-text-muted">{activeLease ? `Owned by ${state.owner_name}` : pendingStartRequest ? "The other admin must approve the start before the controller can act." : waitingForApprovedStart ? state.requested_owner ? `Approved for ${state.requested_owner}; waiting for that laptop controller.` : "Start is enabled; waiting for an online laptop controller." : pendingStopRequest ? "The current owner must approve this stop request." : "Start it here or schedule the next action."}</p>
                  </div>
                </div>
                <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${activeLease ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300" : approvalPending ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300" : "border-border bg-background text-text-muted"}`}>{activeLease ? (state?.server_started_at ? "RUNNING" : "STARTING") : pendingStartRequest ? "WAITING APPROVAL" : waitingForApprovedStart ? "APPROVED" : pendingStopRequest ? "WAITING APPROVAL" : "OFFLINE"}</span>
              </div>

              <dl className="mt-5 grid gap-x-6 gap-y-4 border-t border-border pt-4 sm:grid-cols-2">
                <div><dt className="text-[10px] font-black uppercase tracking-wider text-text-muted">Started by</dt><dd className="mt-1 text-sm font-bold text-text">{state?.owner_name || "—"}</dd></div>
                <div><dt className="text-[10px] font-black uppercase tracking-wider text-text-muted">Running on device</dt><dd className="mt-1 break-all text-sm font-bold text-text">{state?.owner_device || "—"}</dd></div>
                <div><dt className="text-[10px] font-black uppercase tracking-wider text-text-muted">Last heartbeat</dt><dd className="mt-1 text-xs font-semibold text-text">{localTime(state?.heartbeat_at)}</dd></div>
                <div><dt className="text-[10px] font-black uppercase tracking-wider text-text-muted">Lease expires</dt><dd className="mt-1 text-xs font-semibold text-text">{activeLease ? localTime(state?.lease_until) : "—"}</dd></div>
                <div><dt className="text-[10px] font-black uppercase tracking-wider text-text-muted">Docker stack started</dt><dd className="mt-1 text-xs font-semibold text-text">{localTime(state?.server_started_at)}</dd></div>
                <div><dt className="text-[10px] font-black uppercase tracking-wider text-text-muted">Selected startup laptop</dt><dd className="mt-1 text-sm font-bold text-text">{state?.owner_name || state?.requested_owner || "First online laptop"}</dd></div>
              </dl>

              {snapshot?.backendUrl && <a className="mt-4 inline-flex items-center gap-1.5 break-all text-xs font-bold text-accent underline underline-offset-4" href={`${snapshot.backendUrl.replace(/\/+$/, "")}/api/status`}><ExternalLink size={13} /> Current MQTT backend</a>}

              <div className="mt-5 border-t border-border pt-4">
                <div className="mb-2 flex items-center gap-2 text-xs font-black text-text"><Server size={14} className="text-accent" /> Docker services</div>
                {serviceRows.length ? <div className="flex flex-wrap gap-2">{serviceRows.map((service, index) => <span key={`${service.service || "service"}-${index}`} className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold text-text"><span className={`h-1.5 w-1.5 rounded-full ${/running/i.test(service.state || "") ? "bg-emerald-500" : "bg-amber-500"}`} />{service.service || "container"}<span className="text-text-muted">{service.state || "unknown"}{service.health ? ` · ${service.health}` : ""}</span></span>)}</div> : <p className="text-xs font-medium text-text-muted">No running container details have been reported yet.</p>}
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <h3 className="text-sm font-black text-text">Start or stop the server</h3>
              <p className="mt-1 text-xs leading-5 text-text-muted">Starting your own laptop and stopping your own server happen immediately. Actions targeting the other admin’s laptop wait for that owner.</p>
              <div className="mt-4 grid gap-2">
                <button type="button" onClick={() => void act("start", "hemanth")} disabled={Boolean(busy) || activeLease || Boolean(state?.desired_run) || Boolean(pendingDirectRequest) || !snapshot?.configured} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-black text-[var(--btn-text)] shadow-sm hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">{busy === "start-hemanth" ? <LoaderCircle size={14} className="animate-spin" /> : <Play size={14} />}{busy === "start-hemanth" ? "Starting…" : currentAdminOwner === "hemanth" ? "Start my MQTT server" : "Request start on Hemanth’s laptop"}</button>
                <button type="button" onClick={() => void act("start", "lrv")} disabled={Boolean(busy) || activeLease || Boolean(state?.desired_run) || Boolean(pendingDirectRequest) || !snapshot?.configured} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-xs font-black text-text hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-50">{busy === "start-lrv" ? <LoaderCircle size={14} className="animate-spin" /> : <Play size={14} />}{busy === "start-lrv" ? "Starting…" : currentAdminOwner === "lrv" ? "Start my MQTT server" : "Request start on LRV’s laptop"}</button>
                <button type="button" onClick={() => void act("stop")} disabled={Boolean(busy) || (!currentAdminOwnsServer && Boolean(pendingStopRequest)) || (!activeLease && !state?.desired_run)} className="mt-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-red-500/30 bg-red-500/5 px-4 text-xs font-black text-red-600 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-300">{busy === "stop" ? <LoaderCircle size={14} className="animate-spin" /> : <Square size={13} />}{busy === "stop" ? "Stopping…" : currentAdminOwnsServer ? "Stop my MQTT server" : pendingStopRequest ? "Stop approval pending" : "Request server stop"}</button>
              </div>
              <p className="mt-4 flex items-start gap-2 text-[10px] font-medium leading-4 text-text-muted"><Clock3 size={13} className="mt-0.5 shrink-0" />The owner renews its lease every few seconds. If that laptop or its internet connection fails, the other controller waits for the lease to expire before taking over.</p>
            </div>
          </div>

          <section className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-text">Approval requests</h3>
                <p className="mt-1 text-xs leading-5 text-text-muted">Your own start and stop are direct. Actions targeting the other admin’s server wait for that owner. Own schedules are automatic too.</p>
              </div>
              <span className="rounded-full border border-amber-500/30 px-2 py-1 text-[10px] font-black text-amber-600 dark:text-amber-300">{requests.length} pending</span>
            </div>
            {requests.length ? <div className="mt-3 grid gap-2">{requests.map((request) => {
              const isOwn = (request.requested_by || '').toLowerCase() === (adminEmail || '').toLowerCase();
              const label = request.schedule_id ? `Scheduled ${request.action}` : `Immediate ${request.action}`;
              return <div key={request.id} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="text-xs font-black text-text">{label}{request.owner_name ? ` · ${request.owner_name === 'lrv' ? 'LRV’s laptop' : 'Hemanth’s laptop'}` : ''}</p><p className="mt-1 break-words text-[10px] font-semibold text-text-muted">Requested by {request.requested_by}{request.scheduled_at ? ` · ${localTime(request.scheduled_at)}` : ''}</p><p className="mt-1 text-[10px] font-bold text-amber-600 dark:text-amber-300">{isOwn ? 'Waiting for the other admin' : 'Your approval is required'}</p></div><div className="flex shrink-0 gap-2"><button type="button" onClick={() => void reviewRequest(request.id, 'reject')} disabled={isOwn || Boolean(busy)} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-red-500/30 px-3 text-[10px] font-black text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:text-red-300">{busy === `reject-${request.id}` ? <><LoaderCircle size={12} className="animate-spin" /> Rejecting…</> : <><X size={12} /> Reject</>}</button><button type="button" onClick={() => void reviewRequest(request.id, 'approve')} disabled={isOwn || Boolean(busy)} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-accent px-3 text-[10px] font-black text-[var(--btn-text)] disabled:cursor-not-allowed disabled:opacity-40">{busy === `approve-${request.id}` ? <><LoaderCircle size={12} className="animate-spin" /> Approving…</> : <><Check size={12} /> Approve</>}</button></div></div>;
            })}</div> : <p className="mt-3 rounded-xl border border-border bg-card p-3 text-xs font-semibold text-text-muted">No action is waiting for approval.</p>}
          </section>

          <section className="grid gap-4 lg:grid-cols-[minmax(280px,.75fr)_minmax(0,1.25fr)]">
            <form onSubmit={scheduleStart} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <div className="flex items-center gap-2"><Clock3 size={16} className="text-accent" /><h3 className="text-sm font-black text-text">Schedule a one-time action</h3></div>
              <p className="mt-1 text-xs leading-5 text-text-muted">A schedule for your own server is active immediately. If it targets the other admin’s server, that owner must approve it.</p>
              <label className="mt-4 block text-[10px] font-black uppercase tracking-wider text-text-muted" htmlFor="mqtt-schedule-action">Action</label>
              <AppSelect id="mqtt-schedule-action" value={scheduleAction} onChange={(event) => setScheduleAction(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-text outline-none focus:border-accent"><option value="start">Start MQTT server</option><option value="stop">Stop MQTT server</option></AppSelect>
              {scheduleAction === "start" ? <><label className="mt-4 block text-[10px] font-black uppercase tracking-wider text-text-muted" htmlFor="mqtt-schedule-owner">Laptop to start</label><AppSelect id="mqtt-schedule-owner" value={scheduleOwner} onChange={(event) => setScheduleOwner(event.target.value)} className="mt-1.5 min-h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-text outline-none focus:border-accent"><option value="hemanth">Hemanth’s laptop</option><option value="lrv">LRV’s laptop</option></AppSelect></> : <p className="mt-4 rounded-xl border border-border bg-background p-3 text-[11px] font-semibold leading-5 text-text-muted">The schedule runs when the target owner’s controller is online. A stop targeting your friend’s server needs their approval.</p>}
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div><label className="block text-[10px] font-black uppercase tracking-wider text-text-muted" htmlFor="mqtt-schedule-date">Date</label><input id="mqtt-schedule-date" type="date" value={scheduleDate} onChange={(event) => setScheduleDate(event.target.value)} required className="admin-date-input mt-1.5 min-h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-text outline-none focus:border-accent" /></div>
                <div><label className="block text-[10px] font-black uppercase tracking-wider text-text-muted" htmlFor="mqtt-schedule-time">Time</label><input id="mqtt-schedule-time" type="time" value={scheduleTime} onChange={(event) => setScheduleTime(event.target.value)} required className="admin-time-input mt-1.5 min-h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-bold text-text outline-none focus:border-accent" /></div>
              </div>
              <button type="submit" disabled={Boolean(busy)} className="mt-4 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-xl border border-accent/40 bg-accent/10 px-4 text-xs font-black text-accent hover:bg-accent/15 disabled:opacity-50">{busy === "schedule" ? <LoaderCircle size={14} className="animate-spin" /> : <Clock3 size={14} />}{busy === "schedule" ? "Saving…" : `Save scheduled ${scheduleAction}`}</button>
              <p className="mt-3 text-[10px] font-medium leading-4 text-text-muted">If the required controller is offline when the time arrives, the schedule is marked missed and does not run later.</p>
            </form>
            <div className="rounded-2xl border border-border bg-card p-4 sm:p-5">
                <h3 className="text-sm font-black text-text">Scheduled actions</h3>
              <div className="mt-3 divide-y divide-border">
                {schedulesLoading ? <p role="status" className="inline-flex w-full items-center justify-center gap-2 py-7 text-center text-xs font-semibold text-text-muted"><LoaderCircle size={14} className="animate-spin" /> Loading scheduled actions…</p> : schedules.length ? schedules.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"><div className="min-w-0"><p className="text-xs font-bold text-text">{item.action === "stop" ? "Stop MQTT server" : `Start on ${item.owner_name === "lrv" ? "LRV’s laptop" : "Hemanth’s laptop"}`} <span className="font-medium text-text-muted">· {localTime(item.scheduled_at)}</span></p><p className={`mt-1 text-[10px] font-black uppercase tracking-wider ${item.status === "pending_approval" ? "text-amber-600 dark:text-amber-300" : "text-text-muted"}`}>{item.status.replaceAll("_", " ")}</p></div>{["pending", "pending_approval"].includes(item.status) && <button type="button" onClick={() => void cancelSchedule(item.id)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[10px] font-black text-text hover:border-red-400/50 hover:text-red-500 disabled:opacity-50">{busy === `cancel-${item.id}` ? <><LoaderCircle size={12} className="animate-spin" /> Cancelling…</> : "Cancel"}</button>}</div>) : <p className="py-7 text-center text-xs font-semibold text-text-muted">No scheduled actions yet.</p>}
              </div>
            </div>
          </section>
        </>
      )}
    </section>
  );
}
