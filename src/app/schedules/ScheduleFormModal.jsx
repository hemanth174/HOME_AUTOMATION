"use client";
import AppSelect from '@/components/AppSelect';
import { DAY_FULL, DAY_NAMES, formatDays, formatScheduleDate, formatTime, toDateInputValue } from "./scheduleUtils";
import { DevicePicker, TimePicker12h } from "./SchedulePickers";

export default function ScheduleFormModal({ state }) {
  const {
    showModal,
    closeModal,
    editingSchedule,
    selectedDevices,
    scheduleDays,
    scheduleTime,
    scheduleAction,
    scheduleMode,
    scheduleDate,
    setScheduleDate,
    changeScheduleMode,
    timeError,
    timeConfirmed,
    isSaving,
    scheduleDraftChanged,
    devices,
    toggleDeviceSelection,
    handleTimeChange,
    confirmTime,
    toggleDay,
    addSchedule,
    setScheduleAction,
  } = state;

  if (!showModal) return null;

  return (
    <div
      className="vt-desktop-drawer fixed inset-0 z-[1000] flex items-center justify-center bg-black/65 p-[22px] backdrop-blur-md animate-scale-in max-md:items-end max-md:p-0"
      onClick={closeModal}
    >
      <div
        className="vt-desktop-drawer-panel max-h-[88vh] w-[min(100%,440px)] overflow-auto rounded-[18px] border border-border bg-card p-6 shadow-2xl animate-fade-up max-md:w-full max-md:max-h-[92vh] max-md:rounded-t-[24px] max-md:rounded-b-none max-md:pb-10"
        onClick={(event) => event.stopPropagation()}
      >
        <div data-sheet-drag-zone="1" className="shrink-0 touch-none">
          <div data-sheet-handle="1" className="hidden max-md:block w-12 h-1 cursor-grab touch-none bg-border rounded-full mx-auto -mt-1 mb-4 shrink-0 active:cursor-grabbing" />
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-text">
              {editingSchedule ? "Edit Schedule" : "New Schedule"}
            </h2>
            <div className="text-right">
              {selectedDevices.length > 0 && (
                <p className="text-[10px] font-bold text-accent/80">
                  Selected: {selectedDevices.length} device
                  {selectedDevices.length !== 1 ? "s" : ""}
                </p>
              )}
              {scheduleMode === "once" && scheduleDate ? (
                <p className="text-[11px] font-bold text-accent">
                  <span className="rounded border p-0.5">
                    Once · {formatScheduleDate(scheduleDate)}
                  </span>
                </p>
              ) : scheduleDays.length > 0 ? (
                <p className="text-[11px] font-bold text-accent">
                  <span className="rounded border p-0.5">
                    {formatDays(scheduleDays)}
                  </span>
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <form onSubmit={addSchedule} className="flex flex-col gap-4">
          <label className="text-xs font-extrabold tracking-wide text-text-muted">
            Device
          </label>
          <DevicePicker
            devices={devices}
            selectedDevices={selectedDevices}
            onSelect={toggleDeviceSelection}
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-extrabold tracking-wide text-text-muted">
              Time
            </label>
            <TimePicker12h value={scheduleTime} onChange={handleTimeChange} />
            {timeError && (
              <p className="text-[11px] font-bold text-red-500">
                Error: {timeError}
              </p>
            )}
            {timeConfirmed && !timeError && (
              <p className="text-[11px] font-bold text-green-500">
                Time set to {formatTime(scheduleTime)}
              </p>
            )}
            <button
              type="button"
              onClick={confirmTime}
              className="self-end rounded-lg border border-accent/40 bg-accent-bg px-4 py-1.5 text-xs font-extrabold text-accent cursor-pointer"
            >
              {timeConfirmed ? "Confirmed" : "Confirm Time"}
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-extrabold tracking-wide text-text-muted">
              Repeat
            </label>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-input p-1">
              <button
                type="button"
                onClick={() => changeScheduleMode("weekly")}
                className={`rounded-md px-3 py-2 text-xs font-extrabold cursor-pointer transition-colors ${
                  scheduleMode === "weekly"
                    ? "bg-accent text-(--btn-text)"
                    : "text-text-muted hover:text-text"
                }`}
              >
                Repeat weekly
              </button>
              <button
                type="button"
                onClick={() => changeScheduleMode("once")}
                className={`rounded-md px-3 py-2 text-xs font-extrabold cursor-pointer transition-colors ${
                  scheduleMode === "once"
                    ? "bg-accent text-(--btn-text)"
                    : "text-text-muted hover:text-text"
                }`}
              >
                One-time
              </button>
            </div>
          </div>

          {scheduleMode === "once" ? (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-extrabold tracking-wide text-text-muted">
                Date
              </label>
              <input
                type="date"
                min={toDateInputValue()}
                value={scheduleDate}
                onChange={(event) => setScheduleDate(event.target.value)}
                className="admin-date-input w-full rounded-lg border-[1.5px] border-border bg-input px-3 py-2.5 text-sm font-bold text-text outline-none transition-all focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-bg)]"
              />
              {scheduleDate && (
                <p className="text-[11px] font-bold text-accent">
                  Runs once on {formatScheduleDate(scheduleDate)}
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-extrabold tracking-wide text-text-muted">
                Repeat Days
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {DAY_NAMES.map((name, idx) => (
                  <button
                    key={name}
                    type="button"
                    title={DAY_FULL[idx]}
                    onClick={() => toggleDay(idx)}
                    className={`grid h-[38px] w-[38px] place-items-center rounded-full border text-xs font-extrabold cursor-pointer ${
                      scheduleDays.includes(idx)
                        ? "border-accent bg-accent text-(--btn-text)"
                        : "border-border bg-input text-text-muted"
                    }`}
                  >
                    {name[0]}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => toggleDay("all")}
                  className={`rounded-full border px-3 h-[38px] text-xs font-extrabold cursor-pointer ${
                    scheduleDays.length === 7
                      ? "border-accent bg-accent text-(--btn-text)"
                      : "border-border bg-input text-text-muted"
                  }`}
                >
                  Every day
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-extrabold tracking-wide text-text-muted">
              Action
            </label>
            <AppSelect
              value={scheduleAction}
              onChange={(event) =>
                setScheduleAction?.(event.target.value === "true")
              }
              className="w-full rounded-lg border border-border bg-input px-4 py-2.5 text-sm text-text"
            >
              <option value="true">Turn ON</option>
              <option value="false">Turn OFF</option>
            </AppSelect>
          </div>

          <div className="mt-4 flex flex-wrap justify-end gap-2.5">
            <button
              type="button"
              data-sheet-close="1"
              onClick={closeModal}
              className="inline-flex min-h-[36px] items-center rounded-lg border border-border px-4 text-xs font-semibold text-text cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={Boolean(timeError) || !timeConfirmed || (scheduleMode === "weekly" ? !scheduleDays.length : !scheduleDate) || isSaving || (Boolean(editingSchedule) && !scheduleDraftChanged)}
              className="inline-flex min-h-[36px] items-center rounded-lg bg-accent px-5 text-xs font-extrabold text-(--btn-text) cursor-pointer disabled:opacity-40 disabled:cursor-wait"
            >
              {isSaving ? "Saving..." : editingSchedule ? "Save Changes" : "Create Schedule"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
