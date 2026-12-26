"use client";

import AppSelect from '@/components/AppSelect';
import { useEffect, useState } from "react";
import { Bell, Keyboard, LayoutGrid, Mail, Mic, MonitorSmartphone, RotateCcw, Send, SlidersHorizontal, Zap } from "lucide-react";
import { supabase } from "@/lib/supabase";
import {
  ensurePushSubscription,
  getNotificationPermission,
  isPushEnabledForUser,
  requestBrowserNotificationPermission,
  setPushEnabledForUser,
} from "@/lib/browserNotifications";
import {
  isVoiceAgentAvailable,
  isVoiceAgentVisible,
  setVoiceAgentVisible,
} from "@/lib/agentVisibility";
import Toast from "@/components/Toast";
import { DASHBOARD_SHORTCUTS, defaultShortcuts, readShortcuts, shortcutLabel, writeShortcuts } from "@/lib/dashboardShortcuts";
import DeviceSessionsSection from '@/components/DeviceSessionsSection';
import TelegramSection from '@/components/TelegramSection';

function SettingSwitch({ label, description, checked, onChange, disabled = false }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-input px-4 py-3">
      <div className="min-w-0">
        <p className="text-xs sm:text-sm font-extrabold">{label}</p>
        <p className="mt-0.5 text-[11px] font-semibold leading-relaxed text-text-muted">
          {description}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-8 w-14 shrink-0 rounded-full border transition-colors ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"} ${checked ? "bg-(--pg-control-on) border-(--pg-control-on)" : "bg-toggle-track border-toggle-track"}`}
      >
        <span
          className={`absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-white shadow transition-all ${checked ? "left-[calc(100%-1.75rem)]" : "left-1"}`}
        />
      </button>
    </div>
  );
}

const DEFAULT_ENERGY_SETTINGS = {
  tariff: "8.00",
  voltage: "230",
  currency: "INR",
  timezone: "Asia/Kolkata",
};

const DEFAULT_NOTIFICATION_SETTINGS = {
  notificationsEnabled: true,
  notifyAlarm: true,
  notifySchedule: true,
  notifyDeviceOffline: true,
  scheduleLeadMinutes: "5",
  notifyEnergy: true,
  energyThreshold: "3",
  notifyGhost: true,
  ghostSummaryHour: "20",
};

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [tariff, setTariff] = useState("8.00");
  const [voltage, setVoltage] = useState("230");
  const [currency, setCurrency] = useState("INR");
  const [timezone, setTimezone] = useState("Asia/Kolkata");
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [notifyAlarm, setNotifyAlarm] = useState(true);
  const [notifySchedule, setNotifySchedule] = useState(true);
  const [notifyDeviceOffline, setNotifyDeviceOffline] = useState(true);
  const [scheduleLeadMinutes, setScheduleLeadMinutes] = useState("5");
  const [notifyEnergy, setNotifyEnergy] = useState(true);
  const [energyThreshold, setEnergyThreshold] = useState("3");
  const [notifyGhost, setNotifyGhost] = useState(true);
  const [ghostSummaryHour, setGhostSummaryHour] = useState("20");
  const [reportFrequency, setReportFrequency] = useState("off");
  const [dashboardViewSwitcherEnabled, setDashboardViewSwitcherEnabled] = useState(false);
  const [activeTab, setActiveTab] = useState("dashboard");
  const [shortcuts, setShortcuts] = useState(defaultShortcuts);
  const [notificationPermission, setNotificationPermission] = useState("default");
  const [browserPushEnabled, setBrowserPushEnabled] = useState(false);
  const [agentAvailable, setAgentAvailable] = useState(false);
  const [agentVisible, setAgentVisible] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingNotifications, setSavingNotifications] = useState(false);
  const [savingDashboard, setSavingDashboard] = useState(false);
  const [savingReports, setSavingReports] = useState(false);
  const [toast, setToast] = useState("");
  const [savedEnergySettings, setSavedEnergySettings] = useState(DEFAULT_ENERGY_SETTINGS);
  const [savedNotificationSettings, setSavedNotificationSettings] = useState(DEFAULT_NOTIFICATION_SETTINGS);
  const [savedDashboardSettings, setSavedDashboardSettings] = useState({
    dashboardViewSwitcherEnabled: false,
  });
  const [savedReportFrequency, setSavedReportFrequency] = useState("off");

  useEffect(() => {
    let active = true;
    const loadSettings = async () => {
      const {
        data: { user: currentUser },
      } = await supabase.auth.getUser();
      if (!active) return;
      if (!currentUser) {
        window.location.href = "/login";
        return;
      }
      // The Telegram bot links straight to its own tab.
      if (new URLSearchParams(window.location.search).get("tab") === "telegram") setActiveTab("telegram");

      const { data } = await supabase
        .from("user_settings")
        .select("*")
        .eq("user_id", currentUser.id)
        .maybeSingle();

      const detectedTimeZone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";

      const nextEnergySettings = {
        tariff: String(data?.tariff_per_kwh ?? DEFAULT_ENERGY_SETTINGS.tariff),
        voltage: String(data?.voltage ?? DEFAULT_ENERGY_SETTINGS.voltage),
        currency: data?.currency || DEFAULT_ENERGY_SETTINGS.currency,
        timezone: data?.timezone || detectedTimeZone,
      };
      const nextNotificationSettings = {
        notificationsEnabled: data?.notifications_enabled !== false,
        notifyAlarm: data?.notify_alarm !== false,
        notifySchedule: data?.notify_schedule !== false,
        notifyDeviceOffline: data?.notify_device_offline !== false,
        scheduleLeadMinutes: String(data?.schedule_lead_minutes ?? DEFAULT_NOTIFICATION_SETTINGS.scheduleLeadMinutes),
        notifyEnergy: data?.notify_energy !== false,
        energyThreshold: String(data?.energy_device_kwh_threshold ?? DEFAULT_NOTIFICATION_SETTINGS.energyThreshold),
        notifyGhost: data?.notify_ghost !== false,
        ghostSummaryHour: String(data?.ghost_summary_hour ?? DEFAULT_NOTIFICATION_SETTINGS.ghostSummaryHour),
      };
      const nextDashboardSettings = {
        dashboardViewSwitcherEnabled: data?.dashboard_view_switcher_enabled === true,
      };

      setUser(currentUser);
      setShortcuts(readShortcuts(currentUser.id));
      setTariff(nextEnergySettings.tariff);
      setVoltage(nextEnergySettings.voltage);
      setCurrency(nextEnergySettings.currency);
      setTimezone(nextEnergySettings.timezone);
      setNotificationsEnabled(nextNotificationSettings.notificationsEnabled);
      setNotifyAlarm(nextNotificationSettings.notifyAlarm);
      setNotifySchedule(nextNotificationSettings.notifySchedule);
      setNotifyDeviceOffline(nextNotificationSettings.notifyDeviceOffline);
      setScheduleLeadMinutes(nextNotificationSettings.scheduleLeadMinutes);
      setNotifyEnergy(nextNotificationSettings.notifyEnergy);
      setEnergyThreshold(nextNotificationSettings.energyThreshold);
      setNotifyGhost(nextNotificationSettings.notifyGhost);
      setGhostSummaryHour(nextNotificationSettings.ghostSummaryHour);
      setReportFrequency(data?.analytics_report_frequency || "off");
      setSavedReportFrequency(data?.analytics_report_frequency || "off");
      setDashboardViewSwitcherEnabled(nextDashboardSettings.dashboardViewSwitcherEnabled);
      setSavedEnergySettings(nextEnergySettings);
      setSavedNotificationSettings(nextNotificationSettings);
      setSavedDashboardSettings(nextDashboardSettings);
      setNotificationPermission(getNotificationPermission());
      setBrowserPushEnabled(getNotificationPermission() === "granted" && isPushEnabledForUser(currentUser.id));
       setAgentAvailable(isVoiceAgentAvailable());
       setAgentVisible(isVoiceAgentVisible());
      setLoading(false);
    };
    loadSettings();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    const syncPushPreference = (event) => {
      if (event.detail?.userId === user.id) setBrowserPushEnabled(Boolean(event.detail.enabled));
    };
    window.addEventListener('vikatech-push-preference-change', syncPushPreference);
    return () => window.removeEventListener('vikatech-push-preference-change', syncPushPreference);
  }, [user]);

  const energySettingsChanged =
    tariff !== savedEnergySettings.tariff ||
    voltage !== savedEnergySettings.voltage ||
    currency !== savedEnergySettings.currency ||
    timezone !== savedEnergySettings.timezone;

  const notificationSettingsChanged =
    notificationsEnabled !== savedNotificationSettings.notificationsEnabled ||
    notifyAlarm !== savedNotificationSettings.notifyAlarm ||
    notifySchedule !== savedNotificationSettings.notifySchedule ||
    notifyDeviceOffline !== savedNotificationSettings.notifyDeviceOffline ||
    scheduleLeadMinutes !== savedNotificationSettings.scheduleLeadMinutes ||
    notifyEnergy !== savedNotificationSettings.notifyEnergy ||
    energyThreshold !== savedNotificationSettings.energyThreshold ||
    notifyGhost !== savedNotificationSettings.notifyGhost ||
    ghostSummaryHour !== savedNotificationSettings.ghostSummaryHour;

  const dashboardSettingsChanged =
    dashboardViewSwitcherEnabled !== savedDashboardSettings.dashboardViewSwitcherEnabled;

  const reportSettingsChanged = reportFrequency !== savedReportFrequency;

  const changeShortcut = (actionId, nextKey) => {
    if (!user) return;
    const updated = { ...shortcuts };
    const previousKey = updated[actionId];
    const conflictingAction = DASHBOARD_SHORTCUTS.find(({ id }) => id !== actionId && updated[id] === nextKey);
    if (conflictingAction && nextKey) updated[conflictingAction.id] = previousKey || '';
    updated[actionId] = nextKey;
    setShortcuts(updated);
    try {
      writeShortcuts(user.id, updated);
      setToast(conflictingAction && nextKey ? 'Shortcuts swapped to keep every key unique.' : 'Shortcut saved on this device.');
    } catch {
      setToast('Could not save shortcuts in this browser.');
    }
  };

  const resetShortcuts = () => {
    if (!user) return;
    const defaults = defaultShortcuts();
    setShortcuts(defaults);
    try {
      writeShortcuts(user.id, defaults);
      setToast('Default shortcuts restored.');
    } catch {
      setToast('Could not save shortcuts in this browser.');
    }
  };

  const saveReportSettings = async (event) => {
    event.preventDefault();
    if (!user || savingReports || !reportSettingsChanged) return;
    setSavingReports(true);
    const { error } = await supabase.from("user_settings").upsert({
      user_id: user.id,
      analytics_report_frequency: reportFrequency,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    setSavingReports(false);
    if (!error) setSavedReportFrequency(reportFrequency);
    setToast(error ? `Could not save email reports: ${error.message}` : "Email report preference saved.");
  };

  const saveEnergySettings = async (event) => {
    event.preventDefault();
    if (!user || saving || !energySettingsChanged) return;
    const parsedTariff = parseFloat(tariff);
    const parsedVoltage = parseInt(voltage, 10);
    if (!Number.isFinite(parsedTariff) || parsedTariff <= 0) {
      setToast("Please enter a valid tariff rate.");
      return;
    }
    if (
      !Number.isInteger(parsedVoltage) ||
      parsedVoltage < 100 ||
      parsedVoltage > 500
    ) {
      setToast("Voltage must be between 100 and 500V.");
      return;
    }

    setSaving(true);
    const { error } = await supabase.from("user_settings").upsert(
      {
        user_id: user.id,
        tariff_per_kwh: parsedTariff,
        voltage: parsedVoltage,
        currency,
        timezone,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    setSaving(false);
    if (!error) {
      setSavedEnergySettings({ tariff, voltage, currency, timezone });
    }
    setToast(
      error
        ? `Failed to save settings: ${error.message}`
        : "Energy settings saved successfully!",
    );
  };

  const saveNotificationSettings = async (event) => {
    event.preventDefault();
    if (!user || savingNotifications || !notificationSettingsChanged) return;
    const lead = parseInt(scheduleLeadMinutes, 10);
    const threshold = parseFloat(energyThreshold);
    const ghostHour = parseInt(ghostSummaryHour, 10);

    if (!Number.isInteger(lead) || lead < 0 || lead > 60) {
      setToast("Schedule reminder must be between 0 and 60 minutes.");
      return;
    }
    if (!Number.isFinite(threshold) || threshold <= 0) {
      setToast("Energy threshold must be greater than zero.");
      return;
    }
    if (!Number.isInteger(ghostHour) || ghostHour < 0 || ghostHour > 23) {
      setToast("Choose a valid idle summary hour.");
      return;
    }

    setSavingNotifications(true);
    const { error } = await supabase.from("user_settings").upsert(
      {
        user_id: user.id,
        tariff_per_kwh: parseFloat(tariff) || 8,
        voltage: parseInt(voltage, 10) || 230,
        currency,
        timezone,
        notifications_enabled: notificationsEnabled,
        notify_alarm: notifyAlarm,
        notify_schedule: notifySchedule,
        notify_device_offline: notifyDeviceOffline,
        schedule_lead_minutes: lead,
        notify_energy: notifyEnergy,
        energy_device_kwh_threshold: threshold,
        notify_ghost: notifyGhost,
        ghost_summary_hour: ghostHour,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    setSavingNotifications(false);
    if (!error) {
      setSavedNotificationSettings({
        notificationsEnabled,
        notifyAlarm,
        notifySchedule,
        notifyDeviceOffline,
        scheduleLeadMinutes,
        notifyEnergy,
        energyThreshold,
        notifyGhost,
        ghostSummaryHour,
      });
      setSavedEnergySettings({ tariff, voltage, currency, timezone });
    }
    setToast(
      error
        ? `Failed to save notification settings: ${error.message}`
        : "Notification settings saved successfully!",
    );
  };

  const saveDashboardSettings = async (event) => {
    event.preventDefault();
    if (!user || savingDashboard || !dashboardSettingsChanged) return;
    setSavingDashboard(true);
    const { error } = await supabase.from("user_settings").upsert(
      {
        user_id: user.id,
        dashboard_view_switcher_enabled: dashboardViewSwitcherEnabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    setSavingDashboard(false);
    if (!error) {
      setSavedDashboardSettings({ dashboardViewSwitcherEnabled });
    }
    setToast(
      error
        ? `Failed to save dashboard settings: ${error.message}`
        : "Dashboard settings saved successfully!",
    );
  };

  const enableBrowserNotifications = async () => {
    const permission = await requestBrowserNotificationPermission();
    setNotificationPermission(permission);
    if (permission !== "granted") {
      setToast(
        permission === "denied"
          ? "Browser notifications are blocked. Allow them in your browser settings."
          : "Browser notifications were not enabled.",
      );
      return;
    }

    setPushEnabledForUser(user.id, true);
    const result = await ensurePushSubscription();
    setBrowserPushEnabled(result.ok);
    if (!result.ok) setPushEnabledForUser(user.id, false);
    setToast(
      result.ok
        ? "Browser notifications and background push are enabled."
        : `Browser notifications enabled, but background push failed: ${result.reason}.`,
    );
  };

  return (
    <div className="w-full min-h-screen bg-background text-text pt-16 sm:pt-20 pb-12 px-3.5 sm:px-6 lg:px-8" aria-busy={loading}>
      <div className="max-w-3xl mx-auto space-y-4 sm:space-y-6">
        <header className="flex items-center gap-3 bg-card/60 backdrop-blur-xl border border-border p-4 sm:p-5 rounded-2xl shadow-xl">
          <div className="w-10 h-10 rounded-xl bg-accent-bg flex items-center justify-center text-accent border border-accent/20 shrink-0">
            <SlidersHorizontal size={18} strokeWidth={2.5} />
          </div>
          <div>
            <h1 className="text-base sm:text-xl font-extrabold tracking-tight">
              Settings
            </h1>
            <p className="text-[11px] sm:text-xs text-text-muted mt-0.5">
              Configure energy tracking and assistant controls.
            </p>
          </div>
        </header>

        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex gap-1 overflow-x-auto rounded-2xl border border-border bg-card p-1.5 shadow-sm"
        >
          {[
            { id: "dashboard", label: "Dashboard", icon: LayoutGrid },
            { id: "energy", label: "Energy", icon: Zap },
            { id: "notifications", label: "Notifications", icon: Bell },
            { id: "devices", label: "Devices", icon: MonitorSmartphone },
            { id: "telegram", label: "Telegram", icon: Send },
            { id: "reports", label: "Email reports", icon: Mail },
            { id: "voice", label: "Voice", icon: Mic },
            { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => setActiveTab(id)}
              className={`flex min-h-[42px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-3 text-[11px] font-extrabold transition-colors sm:text-xs ${
                activeTab === id
                  ? "bg-accent text-[var(--btn-text)] shadow-sm"
                  : "text-text-muted hover:bg-accent-bg hover:text-accent"
              }`}
            >
              <Icon size={15} strokeWidth={2.5} />
              {label}
            </button>
          ))}
        </div>

        {activeTab === "dashboard" && (
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-8 shadow-lg">
            <div className="flex items-center gap-3 mb-4 sm:mb-6">
              <div className="w-10 h-10 rounded-xl bg-accent-bg flex items-center justify-center text-accent border border-accent/20 shrink-0">
                <LayoutGrid size={18} strokeWidth={2.5} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                  Dashboard View
                </h2>
                <p className="text-[11px] sm:text-xs font-semibold text-text-muted">
                  Choose whether the dashboard shows List and Carousel view controls.
                </p>
              </div>
            </div>
            <form onSubmit={saveDashboardSettings} className="flex max-w-xl flex-col gap-3.5">
              <SettingSwitch
                label="Enable device view switcher"
                description="Show the List and Carousel buttons in each room. Off by default, so the dashboard keeps its normal view."
                checked={dashboardViewSwitcherEnabled}
                onChange={setDashboardViewSwitcherEnabled}
              />
              <button
                type="submit"
                disabled={savingDashboard || !dashboardSettingsChanged}
                className="w-full sm:w-auto min-h-[44px] rounded-xl bg-accent px-6 py-2.5 text-xs font-extrabold text-[var(--btn-text)] hover:bg-accent-hover transition-colors disabled:opacity-50"
              >
                {savingDashboard ? "Saving..." : "Save Dashboard Settings"}
              </button>
            </form>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
              <div>
                <h3 className="text-sm font-extrabold">Dashboard walkthrough</h3>
                <p className="mt-1 text-xs text-text-muted">Revisit the main controls whenever you want a quick guide.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!user?.id) return;
                  try { sessionStorage.setItem('vikatech:replay-tour', user.id); } catch {}
                  window.location.assign('/');
                }}
                className="inline-flex min-h-10 items-center rounded-xl border border-border px-4 text-xs font-extrabold transition-colors hover:border-accent hover:bg-accent-bg focus-visible:outline-2 focus-visible:outline-accent"
              >
                Replay walkthrough
              </button>
            </div>
          </section>
        )}

        {activeTab === "shortcuts" && (
          <section className="rounded-2xl border border-border bg-card p-4 shadow-lg sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent-bg text-accent"><Keyboard size={18} strokeWidth={2.5} /></div>
                <div><h2 className="text-base font-extrabold">Keyboard shortcuts</h2><p className="mt-1 max-w-xl text-xs leading-relaxed text-text-muted">Use Ctrl + Shift + a number to open a page. Choose a number or turn a shortcut off. Changes save in this browser for your account.</p></div>
              </div>
              <button type="button" onClick={resetShortcuts} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-3 text-xs font-bold hover:bg-card-alt focus-visible:outline-2 focus-visible:outline-accent"><RotateCcw size={14} /> Reset</button>
            </div>
            <div className="mt-5 divide-y divide-border overflow-hidden rounded-xl border border-border">
              {DASHBOARD_SHORTCUTS.map((action) => <div key={action.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4"><label htmlFor={`shortcut-${action.id}`} className="text-xs font-extrabold">{action.label}</label><AppSelect id={`shortcut-${action.id}`} aria-label={`${action.label} shortcut`} value={shortcuts[action.id]} onChange={(event) => changeShortcut(action.id, event.target.value)} className="min-h-10 min-w-[170px] rounded-lg border border-border bg-background px-3 text-xs font-bold text-text"><option value="">Off</option>{Array.from({ length: 9 }, (_, index) => String(index + 1)).map((key) => <option key={key} value={key}>{shortcutLabel(key)}</option>)}</AppSelect></div>)}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-text-muted">Shortcuts pause while you type in a field. On the dashboard, right-click to open the VikaTech menu; hold Shift while right-clicking to use the browser menu.</p>
          </section>
        )}

        {activeTab === "energy" && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-8 shadow-lg">
          <div className="flex items-center gap-3 mb-4 sm:mb-6">
            <div className="w-10 h-10 rounded-xl bg-accent-bg flex items-center justify-center text-accent border border-accent/20 shrink-0">
              <Zap size={18} strokeWidth={2.5} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                Energy &amp; Billing
              </h2>
              <p className="text-[11px] sm:text-xs font-semibold text-text-muted">
                Set the values used for cost tracking.
              </p>
            </div>
          </div>
          <form
            onSubmit={saveEnergySettings}
            className="flex flex-col gap-4 max-w-md"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <label className="flex flex-col gap-1.5 text-xs font-extrabold text-text-muted">
                Electricity Tariff
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={tariff}
                  onChange={(e) => setTariff(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border-[1.5px] border-border bg-input text-text text-xs sm:text-sm outline-none focus:border-accent"
                  required
                />
                <span className="text-[10px] font-semibold">per kWh</span>
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-extrabold text-text-muted">
                Household Voltage
                <input
                  type="number"
                  min="100"
                  max="500"
                  step="1"
                  value={voltage}
                  onChange={(e) => setVoltage(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border-[1.5px] border-border bg-input text-text text-xs sm:text-sm outline-none focus:border-accent"
                  required
                />
                <span className="text-[10px] font-semibold">Volts (V)</span>
              </label>
            </div>
            <label className="flex flex-col gap-1.5 text-xs font-extrabold text-text-muted">
              Currency Symbol
              <AppSelect
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border-[1.5px] border-border bg-input text-text text-xs sm:text-sm outline-none focus:border-accent cursor-pointer"
              >
                <option value="INR">₹ INR — Indian Rupee</option>
                <option value="USD">$ USD — US Dollar</option>
                <option value="EUR">€ EUR — Euro</option>
                <option value="GBP">£ GBP — British Pound</option>
              </AppSelect>
            </label>
            <button
              type="submit"
              disabled={saving || !energySettingsChanged}
                className="w-full sm:w-auto min-h-[44px] rounded-xl bg-accent px-6 py-2.5 text-xs font-extrabold text-[var(--btn-text)] hover:bg-accent-hover transition-colors disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Energy Settings"}
            </button>
          </form>
        </section>
        )}

        {activeTab === "notifications" && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-8 shadow-lg">
          <div className="flex items-center gap-3 mb-4 sm:mb-6">
            <div className="w-10 h-10 rounded-xl bg-accent-bg flex items-center justify-center text-accent border border-accent/20 shrink-0">
              <Bell size={18} strokeWidth={2.5} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                Notifications
              </h2>
              <p className="text-[11px] sm:text-xs font-semibold text-text-muted">
                Alerts for alarms, schedules, energy and idle devices.
              </p>
            </div>
          </div>

          <form
            onSubmit={saveNotificationSettings}
            className="flex flex-col gap-3.5 max-w-xl"
          >
            <SettingSwitch
              label="Enable notifications"
              description="Master switch for all in-app and background alerts."
              checked={notificationsEnabled}
              onChange={setNotificationsEnabled}
            />
            <SettingSwitch
              label="Alarm notifications"
              description="Notify when an alarm fires."
              checked={notifyAlarm}
              onChange={setNotifyAlarm}
              disabled={!notificationsEnabled}
            />
            <SettingSwitch
              label="Schedule reminders"
              description="Remind before a recurring schedule runs."
              checked={notifySchedule}
              onChange={setNotifySchedule}
              disabled={!notificationsEnabled}
            />
            <SettingSwitch
              label="ESP32 power-loss alerts"
              description="Notify when an ESP32 stops checking in for two minutes. This may also indicate a Wi-Fi or Internet outage."
              checked={notifyDeviceOffline}
              onChange={setNotifyDeviceOffline}
              disabled={!notificationsEnabled}
            />
            <SettingSwitch
              label="High energy alerts"
              description="Alert once per device per day when its estimated usage crosses the limit."
              checked={notifyEnergy}
              onChange={setNotifyEnergy}
              disabled={!notificationsEnabled}
            />
            <SettingSwitch
              label="Idle device summary"
              description="Send one daily summary of devices that used no energy."
              checked={notifyGhost}
              onChange={setNotifyGhost}
              disabled={!notificationsEnabled}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-extrabold text-text-muted">
                Reminder lead
                <input
                  type="number"
                  min="0"
                  max="60"
                  step="1"
                  value={scheduleLeadMinutes}
                  onChange={(event) => setScheduleLeadMinutes(event.target.value)}
                  disabled={!notificationsEnabled || !notifySchedule}
                  className="w-full px-3 py-2.5 rounded-xl border-[1.5px] border-border bg-input text-text text-xs sm:text-sm outline-none focus:border-accent disabled:opacity-50"
                />
                <span className="text-[10px] font-semibold">minutes before</span>
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-extrabold text-text-muted">
                Energy limit
                <input
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={energyThreshold}
                  onChange={(event) => setEnergyThreshold(event.target.value)}
                  disabled={!notificationsEnabled || !notifyEnergy}
                  className="w-full px-3 py-2.5 rounded-xl border-[1.5px] border-border bg-input text-text text-xs sm:text-sm outline-none focus:border-accent disabled:opacity-50"
                />
                <span className="text-[10px] font-semibold">kWh per device/day</span>
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-extrabold text-text-muted">
                Idle summary time
                <AppSelect
                  value={ghostSummaryHour}
                  onChange={(event) => setGhostSummaryHour(event.target.value)}
                  disabled={!notificationsEnabled || !notifyGhost}
                  className="w-full px-3 py-2.5 rounded-xl border-[1.5px] border-border bg-input text-text text-xs sm:text-sm outline-none focus:border-accent disabled:opacity-50 cursor-pointer"
                >
                  {Array.from({ length: 24 }, (_, hour) => (
                    <option key={hour} value={hour}>
                      {`${hour % 12 || 12}:00 ${hour >= 12 ? "PM" : "AM"}`}
                    </option>
                  ))}
                </AppSelect>
                <span className="text-[10px] font-semibold">local time ({timezone})</span>
              </label>
            </div>

            <div className="rounded-xl border border-border bg-input p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-xs sm:text-sm font-extrabold">
                    Browser &amp; background notifications
                  </p>
                  <p className="mt-0.5 text-[11px] font-semibold text-text-muted">
                    {notificationPermission === "granted"
                      ? browserPushEnabled ? "Enabled on this device." : "Browser permission allowed; background alerts are off on this device."
                      : notificationPermission === "denied"
                        ? "Blocked. Allow notifications in your browser settings."
                        : notificationPermission === "unsupported"
                          ? "Not supported in this browser."
                          : "Enable to receive alerts when the app is closed."}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={enableBrowserNotifications}
                    disabled={browserPushEnabled}
                    className="min-h-[38px] rounded-xl border border-accent/30 bg-accent-bg px-3.5 py-2 text-[11px] font-extrabold text-accent transition hover:border-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {browserPushEnabled ? "Enabled" : "Enable"}
                  </button>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={savingNotifications || !notificationSettingsChanged}
              className="w-full sm:w-auto min-h-[44px] rounded-xl bg-accent px-6 py-2.5 text-xs font-extrabold text-[var(--btn-text)] hover:bg-accent-hover transition-colors disabled:opacity-50"
            >
              {savingNotifications ? "Saving..." : "Save Notification Settings"}
            </button>
          </form>
        </section>
        )}

        {activeTab === "reports" && (
          <section className="rounded-2xl border border-border bg-card p-4 shadow-lg sm:p-8">
            <div className="mb-5 flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent-bg text-accent"><Mail size={18} strokeWidth={2.5} /></div>
              <div>
                <h2 className="text-sm font-extrabold tracking-tight sm:text-base">Analytics by email</h2>
                <p className="mt-1 text-xs leading-relaxed text-text-muted">Receive a PDF report at {user?.email}. Reports use recorded activity and estimated energy, not power meter readings.</p>
              </div>
            </div>
            <form onSubmit={saveReportSettings} className="max-w-xl space-y-4">
              <fieldset className="grid gap-2 sm:grid-cols-3">
                <legend className="mb-2 text-xs font-extrabold">Report frequency</legend>
                {[
                  { value: 'off', title: 'Off', detail: 'No report emails' },
                  { value: 'weekly', title: 'Weekly', detail: 'Previous Monday–Sunday' },
                  { value: 'monthly', title: 'Monthly', detail: 'Previous calendar month' },
                ].map((option) => (
                  <label key={option.value} className={`flex cursor-pointer items-start gap-2 rounded-xl border p-3 transition-colors ${reportFrequency === option.value ? 'border-accent bg-accent-bg' : 'border-border bg-input hover:border-accent/50'}`}>
                    <input type="radio" name="report-frequency" value={option.value} checked={reportFrequency === option.value} onChange={() => setReportFrequency(option.value)} className="mt-0.5 accent-[var(--accent)]" />
                    <span><span className="block text-xs font-extrabold">{option.title}</span><span className="mt-1 block text-[11px] leading-snug text-text-muted">{option.detail}</span></span>
                  </label>
                ))}
              </fieldset>
              <p className="text-[11px] leading-relaxed text-text-muted">Reports are sent after a completed week or month in your saved time zone ({timezone}). Your account email is the recipient.</p>
              <button type="submit" disabled={savingReports || !reportSettingsChanged} className="min-h-11 rounded-xl bg-accent px-6 text-xs font-extrabold text-[var(--btn-text)] disabled:opacity-50">{savingReports ? 'Saving…' : 'Save email preference'}</button>
            </form>
          </section>
        )}

        {activeTab === "devices" && <DeviceSessionsSection />}

        {activeTab === "telegram" && <TelegramSection />}

        {activeTab === "voice" && (
        <section className="rounded-2xl border border-border bg-card p-4 sm:p-8 shadow-lg">
          <div className="flex items-center gap-3 mb-4 sm:mb-6">
            <div className="w-10 h-10 rounded-xl bg-accent-bg flex items-center justify-center text-accent border border-accent/20 shrink-0">
              <Mic size={18} strokeWidth={2.5} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                Voice Agent
              </h2>
              <p className="text-[11px] sm:text-xs font-semibold text-text-muted">
                Show or hide voice controls across the app.
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 max-w-md rounded-xl border border-border bg-input px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-extrabold">
                Voice assistant button
              </p>
              <p className="text-[11px] font-semibold text-text-muted mt-0.5 leading-relaxed">
                {!agentAvailable
                  ? "Disabled on the deployed site. An administrator must enable it for this deployment."
                  : agentVisible
                   ? "Visible — floating mic and schedule/alarm voice buttons are shown."
                   : "Hidden — all voice controls are removed from every page."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={agentAvailable && agentVisible}
              aria-label="Show voice agent"
              disabled={!agentAvailable}
              onClick={() => {
                const next = !agentVisible;
                setAgentVisible(next);
                setVoiceAgentVisible(next);
                setToast(next ? "Voice agent shown." : "Voice agent hidden.");
              }}
              className={`relative h-8 w-14 shrink-0 rounded-full border transition-colors ${agentAvailable ? "cursor-pointer" : "cursor-not-allowed opacity-50"} ${agentVisible ? "bg-(--pg-control-on) border-(--pg-control-on)" : "bg-toggle-track border-toggle-track"}`}
            >
              <span
                className={`absolute top-1/2 -translate-y-1/2 h-6 w-6 rounded-full bg-white shadow transition-all ${agentVisible ? "left-[calc(100%-1.75rem)]" : "left-1"}`}
              />
            </button>
          </div>
        </section>
        )}
      </div>
      <Toast message={toast} onClose={() => setToast("")} />
    </div>
  );
}
