"use client";

import AppSelect from "@/components/AppSelect";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import {
  Check,
  CheckCircle2,
  CircleHelp,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  LoaderCircle,
  Network,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Usb,
  Wifi,
} from "lucide-react";
import { showAdminToast } from "@/lib/adminToast";
import { copyTextToClipboard } from "@/lib/clipboard";
import AdminConfirmDrawer from "./AdminConfirmDrawer";
import DeviceWifiDrawer from "./DeviceWifiDrawer";

const WORKFLOW_STEPS = [
  {
    step: 1,
    title: "Download board .ino",
    detail: "Set Wi-Fi & download each board's file separately.",
    icon: Download,
    badgeClass:
      "border-violet-500/35 bg-violet-500/10 text-violet-700 dark:text-violet-300",
    numClass: "bg-violet-600 text-white",
  },
  {
    step: 2,
    title: "Flash once via USB",
    detail: "Upload the downloaded .ino file to that ESP32.",
    icon: Usb,
    badgeClass:
      "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    numClass: "bg-sky-600 text-white",
  },
  {
    step: 3,
    title: "Online & OTA Wi-Fi",
    detail: "Update Wi-Fi remotely once the board checks in.",
    icon: Wifi,
    badgeClass:
      "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    numClass: "bg-emerald-600 text-white",
  },
];

function ago(value) {
  if (!value) return "Never connected";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Unknown";
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return seconds + "s ago";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
  return Math.floor(seconds / 3600) + "h ago";
}

function CopyableIdentifier({ label, value }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!value) return;
    try {
      await copyTextToClipboard(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-500/20 bg-sky-500/[0.04] px-3 py-1.5 font-mono text-[11px]">
      <div className="min-w-0 flex-1 truncate">
        <span className="text-[10px] uppercase text-text-muted">{label}: </span>
        <span className="font-semibold text-text">{value || "—"}</span>
      </div>
      <button
        type="button"
        onClick={copy}
        title={`Copy ${label}`}
        className="shrink-0 text-sky-600 transition hover:text-sky-500 dark:text-sky-400"
      >
        {copied ? (
          <Check size={13} className="text-emerald-500" />
        ) : (
          <Copy size={13} />
        )}
      </button>
    </div>
  );
}

function BoardStepStrip({ provisioned, directOnline }) {
  const stepStates = [
    { label: "1. Board .ino", done: provisioned, active: !provisioned },
    { label: "2. USB Flash", done: provisioned, active: false },
    {
      label: "3. Online & OTA",
      done: directOnline,
      active: provisioned && !directOnline,
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border/80 bg-card/70 p-2">
      {stepStates.map((item) => (
        <div
          key={item.label}
          className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[10px] font-black ${
            item.done
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : item.active
                ? "bg-violet-500/15 text-violet-700 dark:text-violet-300"
                : "bg-background/60 text-text-muted"
          }`}
        >
          {item.done ? (
            <CheckCircle2 size={12} className="shrink-0 text-emerald-500" />
          ) : (
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                item.active ? "bg-violet-500 animate-pulse" : "bg-slate-400/60"
              }`}
            />
          )}
          <span className="truncate">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

export default function DeviceFleet() {
  const router = useRouter();
  const [accessToken, setAccessToken] = useState("");
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (notice)
      showAdminToast(
        notice,
        /could not|failed|expired|required|before|needs|cannot/i.test(notice)
          ? "error"
          : "success",
      );
  }, [notice]);
  const [busy, setBusy] = useState({});
  const [wifiEditor, setWifiEditor] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [filter, setFilter] = useState("all");

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      setAccessToken(session?.access_token || "");
      if (!session?.access_token) {
        setLoading(false);
        setNotice("Your admin session expired. Sign in again.");
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const loadDevices = useCallback(
    async (silent = false) => {
      if (!accessToken) return;
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const response = await fetch("/api/admin/devices", {
          cache: "no-store",
          headers: { Authorization: "Bearer " + accessToken },
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Could not load hardware fleet");
        setDevices(data.devices || []);
        if (data.migrationRequired) {
          setNotice(
            "Apply supabase/device_management.sql before using remote device management.",
          );
        }
      } catch (error) {
        setNotice(error.message || "Could not load hardware fleet");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    if (!accessToken) return;
    loadDevices();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") loadDevices(true);
    }, 10000);
    return () => clearInterval(interval);
  }, [accessToken, loadDevices]);

  const openWifiEditor = (device, mode) => {
    if (mode === "update") {
      if (!device.provisioned) {
        setNotice(
          "Download and flash this board's enrollment .ino file before updating Wi-Fi remotely.",
        );
        return;
      }
      if (!device.config.directOnline) {
        setNotice(
          "Connect to this board directly before changing its Wi-Fi settings.",
        );
        return;
      }
      router.push(
        "/admin/devices/" + encodeURIComponent(device.id) + "/update",
      );
      return;
    }
    setWifiEditor({ deviceId: device.id, mode });
  };

  const downloadBoardFirmware = (device) => {
    if (!device.provisioned) {
      openWifiEditor(device, "enroll");
      return;
    }
    setConfirmation({
      kind: "firmware",
      deviceId: device.id,
      title: `Download firmware for ${device.boardIdentifier}?`,
      deviceName: device.name,
      message:
        "This generates an individual .ino file for this board only, preserving its device token and Wi-Fi credentials. Flash it over USB to update this board.",
      confirmLabel: "Download Board .ino",
      tone: "accent",
    });
  };

  const executeDownloadBoardFirmware = async (device) => {
    setBusy((current) => ({ ...current, [device.id]: "provision" }));
    setNotice("");
    try {
      const response = await fetch(
        "/api/admin/devices/" + device.id + "/provision",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + accessToken,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({}),
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not prepare board firmware");
      const blob = new Blob([data.firmware], {
        type: "text/x-c++src;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = data.fileName || device.boardIdentifier + "-vikatech.ino";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setNotice(
        data.message ||
          `Downloaded ${device.boardIdentifier}-vikatech.ino. Flash it over USB to update this board.`,
      );
      await loadDevices(true);
    } catch (error) {
      setNotice(error.message || "Could not prepare board firmware");
    } finally {
      setBusy((current) => ({ ...current, [device.id]: "" }));
    }
  };

  const revokeDevice = (device) => {
    if (!device.provisioned) return;
    setConfirmation({
      kind: "revoke",
      deviceId: device.id,
      title: "Revoke device credential?",
      deviceName: device.name,
      message:
        "The current firmware will stop authenticating. You will need to download a new per-board .ino file and flash it once over USB.",
      confirmLabel: "Revoke credential",
      tone: "danger",
    });
  };

  const executeRevokeDevice = async (device) => {
    setBusy((current) => ({ ...current, [device.id]: "revoke" }));
    try {
      const response = await fetch(
        "/api/admin/devices/" + device.id + "/revoke",
        {
          method: "POST",
          headers: { Authorization: "Bearer " + accessToken },
        },
      );
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Could not revoke device credential");
      setNotice(
        "Device credential revoked. Download a replacement .ino file for this board and flash it once.",
      );
      await loadDevices(true);
    } catch (error) {
      setNotice(error.message || "Could not revoke device credential");
    } finally {
      setBusy((current) => ({ ...current, [device.id]: "" }));
    }
  };

  const confirmAction = async () => {
    if (!confirmation) return;
    const pending = confirmation;
    setConfirmation(null);
    const device = devices.find((item) => item.id === pending.deviceId);
    if (!device) return;
    if (pending.kind === "firmware") await executeDownloadBoardFirmware(device);
    if (pending.kind === "revoke") await executeRevokeDevice(device);
  };

  const filteredDevices = devices.filter(
    (device) =>
      filter === "all" ||
      (filter === "online" && device.config.online) ||
      (filter === "offline" && !device.config.online) ||
      (filter === "unprovisioned" && !device.provisioned),
  );

  const activeEditorDevice = wifiEditor
    ? devices.find((device) => device.id === wifiEditor.deviceId) || null
    : null;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-sky-500/25 bg-card p-12 text-center text-sm font-semibold text-text-muted">
        <LoaderCircle className="mb-3 animate-spin text-sky-500" size={28} />
        <p className="text-base font-black text-text">
          Loading Enrolled Hardware Fleet…
        </p>
        <p className="mt-1 text-xs text-text-muted">
          Querying Supabase device registry and connection states.
        </p>
      </div>
    );
  }

  const totalBoards = devices.length;
  const directOnlineCount = devices.filter(
    (item) => item.config.directOnline,
  ).length;
  const meshCount = devices.filter(
    (item) =>
      item.config.online && !item.config.directOnline && item.config.meshOnline,
  ).length;
  const unprovisionedCount = devices.filter((item) => !item.provisioned).length;

  return (
    <section className="space-y-4">
      {/* Full-Color Metric Tiles */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/12 via-card to-indigo-500/5 p-3.5 shadow-sm sm:p-4">
          <p className="text-[10px] font-black uppercase tracking-wider text-sky-600 dark:text-sky-400">
            Total Fleet
          </p>
          <p className="mt-1 font-mono text-2xl font-black tabular-nums text-text sm:text-3xl">
            {totalBoards}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/12 via-card to-teal-500/5 p-3.5 shadow-sm sm:p-4">
          <p className="text-[10px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Direct Online
          </p>
          <p className="mt-1 font-mono text-2xl font-black tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-3xl">
            {directOnlineCount}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/12 via-card to-orange-500/5 p-3.5 shadow-sm sm:p-4">
          <p className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Mesh Reachable
          </p>
          <p className="mt-1 font-mono text-2xl font-black tabular-nums text-amber-600 dark:text-amber-400 sm:text-3xl">
            {meshCount}
          </p>
        </div>
        <div className="rounded-2xl border border-violet-500/30 bg-gradient-to-br from-violet-500/12 via-card to-fuchsia-500/5 p-3.5 shadow-sm sm:p-4">
          <p className="text-[10px] font-black uppercase tracking-wider text-violet-600 dark:text-violet-400">
            Needs Enrollment
          </p>
          <p className="mt-1 font-mono text-2xl font-black tabular-nums text-violet-600 dark:text-violet-400 sm:text-3xl">
            {unprovisionedCount}
          </p>
        </div>
      </div>

      {/* Step-by-Step Fleet Workflow */}
      <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-indigo-500/25 bg-gradient-to-r from-violet-500/[0.06] via-sky-500/[0.06] to-emerald-500/[0.06] p-3.5 sm:grid-cols-3 sm:p-4">
        {WORKFLOW_STEPS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.step}
              className="flex items-start gap-3 rounded-xl border border-border/70 bg-card/85 p-3"
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black ${item.numClass}`}
              >
                {item.step}
              </span>
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-xs font-black text-text">
                  <Icon size={13} className="shrink-0 opacity-80" />
                  <span className="truncate">{item.title}</span>
                </p>
                <p className="mt-0.5 text-[11px] leading-4 text-text-muted">
                  {item.detail}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Hardware Container */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        {/* Toolbar Header */}
        <div className="flex flex-col gap-3 border-b border-border bg-gradient-to-r from-sky-500/[0.05] to-indigo-500/[0.04] p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
                <Cpu size={17} />
              </span>
              <h2 className="text-base font-black text-text sm:text-lg">
                ESP32 Hardware Inventory
              </h2>
            </div>
            <p className="mt-1 text-xs font-medium text-text-muted">
              Download each board&apos;s individual .ino file separately and
              manage Wi-Fi over the air.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-indigo-500/30 bg-indigo-500/10 px-3.5 text-xs font-black text-indigo-700 transition hover:bg-indigo-500/20 dark:text-indigo-300"
            >
              <ExternalLink size={14} />
              <span>Back to VikaTech site</span>
            </Link>

            <AppSelect
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="min-h-11 min-w-0 appearance-none rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs font-black text-text outline-none transition focus:border-sky-500"
            >
              <option value="all">All Boards ({devices.length})</option>
              <option value="online">Online Only</option>
              <option value="offline">Offline Only</option>
              <option value="unprovisioned">Needs Enrollment</option>
            </AppSelect>

            <button
              type="button"
              onClick={() => loadDevices(true)}
              disabled={refreshing}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 text-xs font-black text-sky-700 transition hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
            >
              <RefreshCw
                size={14}
                className={refreshing ? "animate-spin" : ""}
              />
              <span className="hidden sm:inline">
                {refreshing ? "Updating…" : "Refresh Fleet"}
              </span>
            </button>
          </div>
        </div>

        {/* Empty State */}
        {filteredDevices.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <CircleHelp size={32} className="text-sky-500/60" />
            <h3 className="mt-3 text-base font-black text-text">
              No hardware boards found
            </h3>
            <p className="mt-1 text-xs text-text-muted">
              Boards appear here when they are assigned to a customer in
              Supabase.
            </p>
          </div>
        ) : (
          /* Responsive Device Grid */
          <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-2">
            {filteredDevices.map((device) => {
              const busyAction = busy[device.id];
              const needsEnrollment = !device.provisioned;
              const canManageDirectly = Boolean(device.config.directOnline);
              const meshOnly = Boolean(
                device.config.online &&
                !device.config.directOnline &&
                device.config.meshOnline,
              );
              const versionText =
                device.config.version == null
                  ? "Not enrolled"
                  : `v${device.config.appliedVersion ?? "—"} applied / v${device.config.version} target`;

              return (
                <article
                  key={device.id}
                  className="flex flex-col justify-between rounded-2xl border border-border bg-background p-4 shadow-sm transition hover:border-sky-500/50 sm:p-5"
                >
                  <div className="space-y-3.5">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                            canManageDirectly
                              ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : needsEnrollment
                                ? "border-violet-500/30 bg-violet-500/15 text-violet-600 dark:text-violet-400"
                                : "border-sky-500/30 bg-sky-500/15 text-sky-600 dark:text-sky-400"
                          }`}
                        >
                          <Cpu size={22} />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-base font-black text-text">
                            {device.name || "ESP32 Controller"}
                          </h3>
                          <p className="mt-0.5 truncate font-mono text-xs text-text-muted">
                            {device.userEmail || "Unassigned"}
                          </p>
                        </div>
                      </div>

                      {/* Status Badge */}
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${
                          canManageDirectly
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : meshOnly
                              ? "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                              : "border-slate-500/30 bg-slate-500/10 text-text-muted"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            canManageDirectly
                              ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)] animate-pulse"
                              : meshOnly
                                ? "bg-amber-500"
                                : "bg-slate-500"
                          }`}
                        />
                        {canManageDirectly
                          ? "Direct Online"
                          : meshOnly
                            ? "Mesh Gateway"
                            : "Offline"}
                      </span>
                    </div>

                    {/* Per-Board Step Progress */}
                    <BoardStepStrip
                      provisioned={device.provisioned}
                      directOnline={canManageDirectly}
                    />

                    {/* Identifiers with One-Click Copy */}
                    <div className="space-y-1.5">
                      <CopyableIdentifier
                        label="Board Identifier"
                        value={device.boardIdentifier}
                      />
                      <CopyableIdentifier
                        label="DB Record ID"
                        value={device.databaseBoardId}
                      />
                    </div>

                    {/* Info Grid */}
                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-border/70 bg-card/70 p-3 text-[11px]">
                      <div>
                        <span className="text-text-muted">Last Check-in</span>
                        <p className="mt-0.5 font-mono font-bold text-text">
                          {ago(device.config.lastSeenAt || device.updatedAt)}
                        </p>
                      </div>
                      <div>
                        <span className="text-text-muted">Config Version</span>
                        <p className="mt-0.5 font-mono font-bold text-text">
                          {versionText}
                        </p>
                      </div>
                    </div>

                    {/* Mesh Note if applicable */}
                    {meshOnly && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
                        <Network size={14} className="mt-0.5 shrink-0" />
                        <span>
                          Reachable through mesh gateway. Direct Wi-Fi
                          connection is required for OTA Wi-Fi edits.
                        </span>
                      </div>
                    )}

                    {/* Device Error if applicable */}
                    {device.config.lastError && (
                      <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-2.5 font-mono text-[11px] text-rose-700 dark:text-rose-300">
                        Error: {device.config.lastError}
                      </div>
                    )}
                  </div>

                  {/* Step-by-Step Board Actions */}
                  <div className="mt-4 space-y-2 border-t border-border/60 pt-4">
                    {needsEnrollment ? (
                      <button
                        type="button"
                        onClick={() => openWifiEditor(device, "enroll")}
                        disabled={Boolean(busyAction)}
                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-xs font-black text-white dark:text-white shadow-sm transition hover:bg-violet-700 disabled:opacity-50"
                      >
                        {busyAction === "provision" ? (
                          <LoaderCircle size={14} className="animate-spin" />
                        ) : (
                          <Download size={14} />
                        )}
                        <span>
                          {busyAction === "provision"
                            ? "Preparing firmware…"
                            : `Step 1: Enter Wi-Fi & Download ${device.boardIdentifier}.ino`}
                        </span>
                      </button>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => downloadBoardFirmware(device)}
                            disabled={Boolean(busyAction)}
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-40"
                          >
                            {busyAction === "provision" ? (
                              <LoaderCircle
                                size={14}
                                className="animate-spin"
                              />
                            ) : (
                              <Download size={14} />
                            )}
                            <span>Download Board .ino</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openWifiEditor(device, "update")}
                            disabled={
                              !device.provisioned ||
                              !canManageDirectly ||
                              Boolean(busyAction)
                            }
                            title={
                              !canManageDirectly
                                ? "Direct connection to this board is required to edit Wi-Fi"
                                : "Update Wi-Fi configuration"
                            }
                            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-black text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Settings2 size={14} />
                            <span>Update Wi-Fi</span>
                          </button>
                        </div>

                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => revokeDevice(device)}
                            disabled={Boolean(busyAction)}
                            className="inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/5 px-3 text-[11px] font-bold text-rose-600 transition hover:bg-rose-500/15 disabled:opacity-50 dark:text-rose-400"
                          >
                            <ShieldAlert size={13} />
                            <span>
                              {busyAction === "revoke"
                                ? "Revoking credential…"
                                : "Revoke Device Credential"}
                            </span>
                          </button>
                        </div>
                      </>
                    )}

                    {needsEnrollment && (
                      <p className="text-[10px] leading-relaxed text-text-muted">
                        {device.credentialRevoked
                          ? "Previous credential was revoked. "
                          : "Enrollment requires an initial USB flash. "}
                        Download this board&apos;s individual .ino file above
                        and flash it once via USB.
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Footer Guidance */}
        <div className="border-t border-border bg-gradient-to-r from-sky-500/[0.04] to-emerald-500/[0.04] p-4 text-[11px] leading-relaxed text-text-muted">
          <p>
            <span className="font-bold text-text">Fleet Workflow:</span> Each
            ESP32 board downloads its own pre-configured{" "}
            <code className="rounded bg-background px-1 py-0.5 font-mono text-[10px]">
              .ino
            </code>{" "}
            file directly from its card above. Flash each board once over USB;
            subsequent Wi-Fi changes are delivered over the air.
          </p>
        </div>
      </div>

      {/* Confirmation Modal Drawer */}
      <AdminConfirmDrawer
        confirmation={confirmation}
        busy={false}
        onCancel={() => setConfirmation(null)}
        onConfirm={confirmAction}
      />

      {/* Wi-Fi Configuration Drawer */}
      {wifiEditor && activeEditorDevice && (
        <DeviceWifiDrawer
          device={activeEditorDevice}
          mode={wifiEditor.mode}
          accessToken={accessToken}
          refreshing={refreshing}
          onClose={() => setWifiEditor(null)}
          onSaved={() => loadDevices(true)}
          onDownloaded={(data) => {
            setNotice(
              data.message ||
                "Board firmware downloaded. Flash it once over USB; Wi-Fi settings are pre-compiled into the file.",
            );
            loadDevices(true);
          }}
          onCheckConnection={() => loadDevices(true)}
        />
      )}
    </section>
  );
}
