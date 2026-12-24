"use client";

import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/lib/supabase";
import { subscribeLive } from "@/lib/liveSync";
import { flushActivity, recordActivity } from "@/lib/activityLogger";
import Toast from "@/components/Toast";
import ConfirmModal from "@/components/ConfirmModal";
import {
  Edit,
  LucidePower,
  LucidePowerOff,
  Trash,
  SlidersHorizontal,
} from "lucide-react";
import PresetModal from "./PresetModal";

const presetActionsSignature = (actions) =>
  JSON.stringify(
    Object.entries(actions || {})
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([deviceId, action]) => [
        deviceId,
        Boolean(action.included),
        Boolean(action.is_on),
      ]),
  );

export default function PresetsPage() {
  const [user, setUser] = useState(null);
  const [presets, setPresets] = useState([]);
  const [devices, setDevices] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState("");
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Edit state — null means "create new", otherwise holds preset being edited
  const [editingPreset, setEditingPreset] = useState(null);

  // Form
  const [presetName, setPresetName] = useState("");
  const [presetActions, setPresetActions] = useState({});
  const [savedPresetDraft, setSavedPresetDraft] = useState(null);
  const [savingPreset, setSavingPreset] = useState(false);

  // ── Auth ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    const init = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        window.location.href = "/login";
        return;
      }
      setUser(user);
    };
    init();
  }, []);

  // ── Fetch ─────────────────────────────────────────────────────────────────
  const fetchData = useCallback(async () => {
    if (!user) return;
      const [presetsRes, devicesRes] = await Promise.all([
        supabase
          .from("presets")
          .select("id, name, actions")
          .eq("user_id", user.id)
          .order("created_at"),
        supabase
          .from("devices")
          .select("id, name, is_on, boards(name)")
          .eq("user_id", user.id)
          .order("relay_index"),
      ]);
      if (presetsRes.data) {
        setPresets(
          presetsRes.data.map((p) => {
            let actions = p.actions;
            if (typeof actions === "string") {
              try {
                actions = JSON.parse(actions);
              } catch (e) {
                actions = [];
              }
            }
            return { ...p, actions };
          }),
        );
      }
      if (devicesRes.data) setDevices(devicesRes.data);
      setLoading(false);
  }, [user]);

  useEffect(() => { void fetchData(); }, [fetchData]);

  // ── Realtime subscriptions ────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel("presets-realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "presets",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          let newPreset = payload.new;
          if (newPreset && typeof newPreset.actions === "string") {
            try {
              newPreset.actions = JSON.parse(newPreset.actions);
            } catch (e) {
              newPreset.actions = [];
            }
          }
          if (payload.eventType === "INSERT") {
            setPresets((prev) =>
              prev.some((p) => p.id === newPreset.id)
                ? prev
                : [...prev, newPreset],
            );
          } else if (payload.eventType === "UPDATE") {
            setPresets((prev) =>
              newPreset.deleted_at ? prev.filter((p) => p.id !== newPreset.id) :
              prev.map((p) => (p.id === newPreset.id ? newPreset : p)),
            );
          } else if (payload.eventType === "DELETE") {
            setPresets((prev) => prev.filter((p) => p.id !== payload.old.id));
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "devices",
          filter: `user_id=eq.${user.id}`,
        },
        async (payload) => {
          if (payload.eventType === "UPDATE") {
            setDevices((prev) =>
              prev.map((d) =>
                d.id === payload.new.id ? { ...d, ...payload.new } : d,
              ),
            );
          } else {
            const { data } = await supabase
              .from("devices")
              .select("id, name, is_on, boards(name)")
              .eq("user_id", user.id)
              .order("relay_index");
            if (data) setDevices(data);
          }
        },
      );
    return subscribeLive(supabase, channel, () => {
      void flushActivity(supabase, user.id);
      return fetchData();
    });
  }, [user, fetchData]);

  // ── Helpers ───────────────────────────────────────────────────────────────
  /** Build a fresh presetActions map from device list, optionally pre-filled from existing preset */
  const buildPresetActions = (deviceList, existingActions = []) => {
    const actions = {};
    deviceList.forEach((d) => {
      const match = existingActions.find((a) => a.device_id === d.id);
      actions[d.id] = {
        included: !!match,
        is_on: match ? match.is_on : true,
      };
    });
    return actions;
  };

  // ── Handlers ──────────────────────────────────────────────────────────────
  const closeModal = () => {
    setShowModal(false);
    setEditingPreset(null);
    setPresetName("");
    setPresetActions({});
    setSavedPresetDraft(null);
  };

  const openCreateModal = () => {
    setEditingPreset(null);
    setPresetActions(buildPresetActions(devices));
    setPresetName("");
    setSavedPresetDraft(null);
    setShowModal(true);
  };

  const openEditModal = (preset) => {
    let actions = preset.actions;
    if (typeof actions === "string") {
      try {
        actions = JSON.parse(actions);
      } catch (e) {
        actions = [];
      }
    }
    const nextActions = buildPresetActions(devices, actions || []);
    setEditingPreset(preset);
    setPresetName(preset.name);
    setPresetActions(nextActions);
    setSavedPresetDraft({
      name: preset.name,
      actions: presetActionsSignature(nextActions),
    });
    setShowModal(true);
  };

  const togglePresetDevice = (deviceId) => {
    setPresetActions((prev) => ({
      ...prev,
      [deviceId]: { ...prev[deviceId], included: !prev[deviceId].included },
    }));
  };

  const togglePresetAction = (deviceId) => {
    setPresetActions((prev) => ({
      ...prev,
      [deviceId]: { ...prev[deviceId], is_on: !prev[deviceId].is_on },
    }));
  };

  const savePreset = async (e) => {
    e.preventDefault();
    if (savingPreset || (editingPreset && !presetFormChanged)) return;
    if (!presetName.trim()) {
      setToast("Please enter a preset name");
      return;
    }
    const actions = Object.entries(presetActions)
      .filter(([, v]) => v.included)
      .map(([deviceId, v]) => ({ device_id: deviceId, is_on: v.is_on }));
    if (actions.length === 0) {
      setToast("Please include at least one device");
      return;
    }

    setSavingPreset(true);
    try {
      if (editingPreset) {
        // ── Edit mode: UPDATE existing preset ──────────────────────────────
        const { error } = await supabase
          .from("presets")
          .update({ name: presetName.trim(), actions })
          .eq("id", editingPreset.id);
        if (error) {
          setToast(error.message);
          return;
        }
        // Optimistic local update (realtime will also sync)
        setPresets((prev) =>
          prev.map((p) =>
            p.id === editingPreset.id
              ? { ...p, name: presetName.trim(), actions }
              : p,
          ),
        );
        closeModal();
        setToast("Preset updated");
      } else {
        // ── Create mode: INSERT new preset ────────────────────────────────
        const { error } = await supabase
          .from("presets")
          .insert({ user_id: user.id, name: presetName.trim(), actions });
        if (error) {
          setToast(error.message);
          return;
        }
        const { data } = await supabase
          .from("presets")
          .select("id, name, actions")
          .eq("user_id", user.id)
          .order("created_at");
        if (data) setPresets(data);
        closeModal();
        setToast("Preset created");
      }
    } finally {
      setSavingPreset(false);
    }
  };

  const presetFormChanged = Boolean(
    !editingPreset ||
    !savedPresetDraft ||
    presetName.trim() !== savedPresetDraft.name ||
    presetActionsSignature(presetActions) !== savedPresetDraft.actions,
  );

  const isPresetActive = (preset) => {
    let actions = preset.actions;
    if (typeof actions === "string") {
      try {
        actions = JSON.parse(actions);
      } catch (e) {
        actions = [];
      }
    }
    if (!actions?.length) return false;
    return actions.every((action) => {
      const device = devices.find((d) => d.id === action.device_id);
      return device && device.is_on === action.is_on;
    });
  };

  // One request for the devices to turn on and one for those to turn off.
  const switchDevices = async (targets, source) => {
    const previous = new Map(targets.map(({ device }) => [device.id, device.is_on]));
    const wanted = new Map(targets.map(({ device, on }) => [device.id, Boolean(on)]));
    const show = (states) => setDevices((prev) =>
      prev.map((device) => (states.has(device.id) ? { ...device, is_on: states.get(device.id) } : device)));
    show(wanted);
    const results = await Promise.all([true, false].map(async (on) => {
      const group = targets.filter((target) => Boolean(target.on) === on).map(({ device }) => device);
      if (!group.length) return true;
      const ids = group.map((device) => device.id);
      const { error } = await supabase.from("devices")
        .update({ is_on: on, last_changed: new Date().toISOString() })
        .eq("user_id", user.id).in("id", ids);
      if (error) {
        show(new Map(ids.map((id) => [id, previous.get(id)])));
        return false;
      }
      void recordActivity(supabase, group.map((device) => ({
        user_id: user.id, device_id: device.id, device_name: device.name,
        action: on ? "turned ON" : "turned OFF", triggered_by: source,
      })));
      return true;
    }));
    return results.every(Boolean);
  };

  const applyPreset = async (preset, deactivate = false) => {
    let actions = preset.actions;
    if (typeof actions === "string") {
      try {
        actions = JSON.parse(actions);
      } catch (e) {
        actions = [];
      }
    }
    const targets = (actions || [])
      .map((action) => ({
        device: devices.find((device) => device.id === action.device_id),
        on: deactivate ? !action.is_on : action.is_on,
      }))
      .filter(({ device }) => device);
    if (!targets.length) {
      setToast(`Preset ${preset.name} has no available devices.`);
      return;
    }
    const saved = await switchDevices(targets, `Preset: ${preset.name}`);
    setToast(saved
      ? `${deactivate ? "Deactivated" : "Activated"}: ${preset.name}`
      : `Could not apply ${preset.name}. Check your connection and retry.`);
  };

  const deletePreset = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    const { data: moved, error } = await supabase.rpc("move_to_trash", { p_kind: "preset", p_id: pendingDelete.id });
    setDeleting(false);
    if (error || !moved) {
      setToast(`Could not move preset to Trash: ${error?.message || "Item not found"}`);
      return;
    }
    setPresets((prev) => prev.filter((p) => p.id !== pendingDelete.id));
    setPendingDelete(null);
    setToast("Preset moved to Trash. Restore it within 30 days.");
  };

  const allOn = async () => {
    if (devices.length === 0) {
      setToast("No devices available to turn ON. Please add a board first.");
      return;
    }
    const devicesToTurnOn = devices.filter((d) => !d.is_on);
    if (devicesToTurnOn.length === 0) {
      setToast("All devices are already ON");
      return;
    }
    const saved = await switchDevices(devicesToTurnOn.map((device) => ({ device, on: true })), "Preset: All ON");
    setToast(saved ? "All devices turned ON" : "Could not reach every device. Check your connection and retry.");
  };

  const allOff = async () => {
    if (devices.length === 0) {
      setToast("No devices available to turn OFF. Please add a board first.");
      return;
    }
    const devicesToTurnOff = devices.filter((d) => d.is_on);
    if (devicesToTurnOff.length === 0) {
      setToast("All devices are already OFF");
      return;
    }
    const saved = await switchDevices(devicesToTurnOff.map((device) => ({ device, on: false })), "Preset: All OFF");
    setToast(saved ? "All devices turned OFF" : "Could not reach every device. Check your connection and retry.");
  };

  const allDevicesOn = devices.length > 0 && devices.every((d) => d.is_on);

  return (
    <>
      <div className="dashboard-container animate-fade-up select-none" aria-busy={loading}>
        <div className="flex justify-between items-center mb-5">
          <h2 className="text-lg font-extrabold text-text tracking-tight">
            Presets
          </h2>
          <div className="flex gap-4 items-center">
           
              <button
                disabled={loading}
                className={`inline-flex h-[32px] w-[32px] items-center justify-center rounded-full border transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95 ${
                  allDevicesOn
                    ? "border-accent bg-accent text-[var(--btn-text)] shadow-gold-glow"
                    : "border-border bg-card text-text-muted hover:border-accent hover:text-accent hover:shadow-[0_0_12px_rgba(201,168,76,0.3)]"
                }`}
                onClick={allDevicesOn ? allOff : allOn}
                title={
                  allDevicesOn ? "Turn all devices OFF" : "Turn all devices ON"
                }
                aria-label={
                  allDevicesOn ? "Turn all devices OFF" : "Turn all devices ON"
                }
              >
                <LucidePower size={17} strokeWidth={2.5} />
              </button>
         

            <button
              disabled={loading}
              className="inline-flex min-h-[30px] items-center justify-center gap-2 rounded-lg bg-accent px-4 py-1 text-xs font-extrabold text-[var(--btn-text)] transition-all duration-250 cursor-pointer hover:bg-accent-hover shadow-gold-glow"
              onClick={openCreateModal}
            >
              Add Preset
            </button>
          </div>
        </div>

        {/* Quick Actions */}

        {loading ? (
          <div className="min-h-[240px]" aria-hidden="true" />
        ) : presets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[24px] border border-border border-dashed bg-card p-10 text-center animate-scale-in max-w-lg mx-auto select-none gap-4">
            <div className="w-12 h-12 rounded-2xl bg-accent-bg flex items-center justify-center text-accent border border-accent/20 shadow-gold-glow">
              <SlidersHorizontal size={24} className="stroke-[2.5px]" />
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="text-base font-extrabold text-text tracking-tight">
                No Presets Configured
              </h3>
              <p className="text-xs text-text-muted font-semibold leading-relaxed px-4">
                Presets let you control multiple devices simultaneously with a
                single tap. Create one now to automate your routine!
              </p>
            </div>
            <button
              onClick={openCreateModal}
              className="inline-flex min-h-[36px] items-center justify-center rounded-xl bg-accent px-5 text-xs font-extrabold text-[var(--btn-text)] transition-all hover:bg-accent-hover shadow-gold-glow cursor-pointer mt-1"
            >
              Create Preset
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {presets.map((preset) => {
              const active = isPresetActive(preset);
              const actions = Array.isArray(preset.actions)
                ? preset.actions
                : [];
              return (
                <div
                  key={preset.id}
                  className={`rounded-[18px] border bg-card p-[14px] shadow-lg transition-all duration-200 hover:-translate-y-px hover:shadow-2xl ${
                    active
                      ? "border-accent bg-[linear-gradient(135deg,rgba(201,168,76,0.14),rgba(255,255,255,0.035))]"
                      : "border-border hover:border-accent/40"
                  }`}
                >
                  <div className="flex justify-between gap-2.5">
                    <div className="flex flex-col gap-2 justify-between">
                      <div className="min-w-0 p-[12px]">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-extrabold text-text">
                            {preset.name}
                          </span>
                          {active && (
                            <span className="shrink-0 rounded-full border border-accent/40 bg-accent-bg px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-accent">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs font-bold text-text-muted">
                          {actions.length} device
                          {actions.length !== 1 ? "s" : ""}
                        </div>
                      </div>

                      <div className="flex min-w-0 flex-wrap gap-1.5">
                        {actions.length === 0 ? (
                          <span className="text-xs font-semibold text-text-muted">
                            No devices
                          </span>
                        ) : (
                          actions.map((action) => {
                            const device = devices.find(
                              (d) => d.id === action.device_id,
                            );
                            return (
                              <span
                                key={action.device_id}
                                className="inline-flex min-w-0 items-center gap-1.5 border border-border bg-card-alt px-2.5 py-1 text-[10px] font-bold text-text-muted"
                              >
                                <span className="max-w-[160px] truncate">
                                  {device?.name || "Removed device"}
                                </span>
                                <span
                                  className={
                                    action.is_on
                                      ? "font-extrabold text-green-500"
                                      : "font-extrabold text-red-500"
                                  }
                                >
                                  {action.is_on ? "ON" : "OFF"}
                                </span>
                              </span>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col justify-end items-enter gap-2 pt-0.5 ">
                      <button
                        className={`inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95 ${
                          active
                            ? "border-accent bg-accent text-[var(--btn-text)] shadow-gold-glow"
                            : "border-border bg-card text-text-muted hover:border-accent hover:text-accent hover:shadow-[0_0_12px_rgba(201,168,76,0.3)]"
                        }`}
                        onClick={() => applyPreset(preset, active)}
                        title={active ? "Deactivate" : "Activate"}
                        aria-label={
                          active ? "Deactivate preset" : "Activate preset"
                        }
                      >
                        {active ? (
                          <LucidePowerOff size={16} strokeWidth={2.5} />
                        ) : (
                          <LucidePower size={16} strokeWidth={2.5} />
                        )}
                      </button>
                      <button
                        className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border border-border bg-card text-text-muted transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95 hover:border-accent hover:text-accent hover:shadow-[0_0_12px_rgba(201,168,76,0.3)]"
                        onClick={() => openEditModal(preset)}
                        title="Edit Preset"
                        aria-label="Edit preset"
                      >
                        <Edit size={16} strokeWidth={2.5} />
                      </button>
                      <button
                        className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border border-red-500/40 bg-red-500/10 text-red-500 transition-all duration-200 cursor-pointer hover:scale-105 active:scale-95 hover:bg-red-500 hover:text-white hover:shadow-[0_0_12px_rgba(239,68,68,0.5)]"
                        onClick={() => setPendingDelete(preset)}
                        title="Delete Preset"
                        aria-label="Delete preset"
                      >
                        <Trash size={16} strokeWidth={2.5} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showModal && (
        <PresetModal
          editingPreset={editingPreset}
          presetActions={presetActions}
          presetName={presetName}
          setPresetName={setPresetName}
          devices={devices}
          savePreset={savePreset}
          closeModal={closeModal}
          togglePresetDevice={togglePresetDevice}
          togglePresetAction={togglePresetAction}
          saving={savingPreset}
          canSave={presetFormChanged}
        />
      )}

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="Delete this preset?"
        description={`“${pendingDelete?.name || "This preset"}” will move to Trash for 30 days.`}
        confirmLabel="Move to Trash"
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={deletePreset}
      />

      <Toast message={toast} onClose={() => setToast("")} />
    </>
  );
}
