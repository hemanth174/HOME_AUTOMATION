"use client";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Power,
  PowerOff,
} from "lucide-react";
import Toast from "@/components/Toast";
import VoiceControl from "@/components/VoiceControl";
import AddBoardModal from "@/components/AddBoardModal";
import EditBoardModal from "@/components/EditBoardModal";
import QuickPresets from "@/components/QuickPresets";
import RoomList from "@/components/pg/RoomList";
import DeviceCard from "@/components/pg/DeviceCard";
import OverviewCards from "@/components/pg/OverviewCards";
import EnergyPanel from "@/components/pg/EnergyPanel";
import ActivityFeed from "@/components/pg/ActivityFeed";
import { isBoardOnline } from "@/components/pg/deviceKind";

export default function DashboardView({ c }) {
  const button = (label, Icon, onClick, disabled = false) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="inline-flex min-h-[36px] items-center justify-center gap-2 rounded-xl border border-(--pg-line) bg-(--pg-card) px-3.5 text-xs font-extrabold text-(--pg-ink) cursor-pointer disabled:cursor-wait disabled:opacity-60 lg:border-(--sidebar-active-text) lg:bg-(--sidebar-active-text) lg:text-(--sidebar-active-bg) lg:hover:border-(--sidebar-active-bg) lg:hover:bg-(--sidebar-active-bg) lg:hover:text-(--sidebar-active-text)"
    >
      <Icon size={14} />
      <span className="max-sm:hidden">{label}</span>
    </button>
  );

  const scrollDeviceCarousel = (direction) => {
    const carousel = c.carouselRef.current;
    if (!carousel) return;
    const cards = [...carousel.querySelectorAll(":scope > article")];
    if (!cards.length) return;
    const left = carousel.getBoundingClientRect().left;
    const positions = cards.map((card) => card.getBoundingClientRect().left - left + carousel.scrollLeft);
    const nearest = positions.reduce(
      (best, position, index) =>
        Math.abs(position - carousel.scrollLeft) < Math.abs(positions[best] - carousel.scrollLeft)
          ? index
          : best,
      0,
    );
    const next = Math.max(0, Math.min(cards.length - 1, nearest + direction));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    carousel.scrollTo({ left: positions[next], behavior: reducedMotion ? "auto" : "smooth" });
  };

  const selectedBoard = c.selectedBoard;
  const selectedDevices = c.selectedDevices;
  const commandBusy = Object.keys(c.pending).length > 0;
  const roomExpanded = selectedBoard
    ? c.expandedBoards?.[selectedBoard.id] !== false
    : true;
  const [listDeviceOrder, setListDeviceOrder] = useState([]);
  const [draggedDeviceId, setDraggedDeviceId] = useState(null);
  const [dragOverDeviceId, setDragOverDeviceId] = useState(null);
  const [isCarouselDragging, setIsCarouselDragging] = useState(false);
  const carouselDragRef = useRef(null);
  const selectedDeviceIdList = selectedDevices.map((device) => String(device.id));
  const selectedDeviceIds = selectedDeviceIdList.join(",");

  useEffect(() => {
    const roomId = selectedBoard?.id;
    if (!roomId) {
      setListDeviceOrder(selectedDeviceIdList);
      return;
    }

    let savedOrder = [];
    try {
      const saved = JSON.parse(
        localStorage.getItem(`vikatech_device_order_${roomId}`) || "[]",
      );
      if (Array.isArray(saved)) savedOrder = saved.map(String);
    } catch {}

    setListDeviceOrder([
      ...savedOrder.filter((id) => selectedDeviceIdList.includes(id)),
      ...selectedDeviceIdList.filter((id) => !savedOrder.includes(id)),
    ]);
    setDraggedDeviceId(null);
    setDragOverDeviceId(null);
  }, [selectedBoard?.id, selectedDeviceIds]);

  const orderedSelectedDevices = listDeviceOrder.length
    ? listDeviceOrder
        .map((id) => selectedDevices.find((device) => String(device.id) === id))
        .filter(Boolean)
    : selectedDevices;

  const handleDeviceDragStart = (event, deviceId) => {
    if (c.deviceView !== "list") return;
    const id = String(deviceId);
    setDraggedDeviceId(id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", id);
  };

  const handleDeviceDragOver = (event, deviceId) => {
    if (!draggedDeviceId || draggedDeviceId === String(deviceId)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDragOverDeviceId(String(deviceId));
  };

  const handleDeviceDrop = (event, deviceId) => {
    event.preventDefault();
    const sourceId = draggedDeviceId || event.dataTransfer.getData("text/plain");
    const targetId = String(deviceId);
    if (!sourceId || sourceId === targetId) {
      setDraggedDeviceId(null);
      setDragOverDeviceId(null);
      return;
    }

    const currentOrder = listDeviceOrder.length
      ? listDeviceOrder
      : selectedDeviceIdList;
    const nextOrder = [...currentOrder];
    const sourceIndex = nextOrder.indexOf(String(sourceId));
    const targetIndex = nextOrder.indexOf(targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;

    nextOrder.splice(sourceIndex, 1);
    nextOrder.splice(targetIndex, 0, String(sourceId));
    setListDeviceOrder(nextOrder);
    try {
      localStorage.setItem(
        `vikatech_device_order_${selectedBoard.id}`,
        JSON.stringify(nextOrder),
      );
    } catch {}
    setDraggedDeviceId(null);
    setDragOverDeviceId(null);
  };

  const handleDeviceDragEnd = () => {
    setDraggedDeviceId(null);
    setDragOverDeviceId(null);
  };

  const handleCarouselPointerDown = (event) => {
    if (c.deviceView !== "carousel" || event.button !== 0 || event.pointerType === "touch") return;
    if (event.target.closest?.("button,a,input,select,textarea")) return;

    const carousel = c.carouselRef.current;
    if (!carousel) return;
    carouselDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScrollLeft: carousel.scrollLeft,
      moved: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setIsCarouselDragging(true);
  };

  const handleCarouselPointerMove = (event) => {
    const drag = carouselDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const distance = event.clientX - drag.startX;
    if (Math.abs(distance) > 4) drag.moved = true;
    if (!drag.moved) return;

    event.preventDefault();
    const carousel = c.carouselRef.current;
    if (carousel) carousel.scrollLeft = drag.startScrollLeft - distance;
  };

  const handleCarouselPointerEnd = (event) => {
    const drag = carouselDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    carouselDragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setIsCarouselDragging(false);
  };

  return (
    <>
      <div className="dashboard-container min-w-0 max-w-full animate-fade-up" aria-busy={c.loading}>
        <OverviewCards
          userName={
            c.user?.user_metadata?.full_name ||
            c.user?.email?.split("@")[0] ||
            "there"
          }
          statusMessage={c.statusMessage}
          totalDevices={c.devices.length}
          activeDevices={c.activeCount}
          boardConnected={c.systemOk}
          estimatedLoadWatts={c.estimatedLoadWatts}
          estimatedEnergyTodayKwh={c.estimatedEnergyTodayKwh}
          systemOk={c.systemOk}
          systemMessage={c.systemMessage}
        />

        {c.loading ? (
          <div className="min-h-[280px]" aria-hidden="true" />
        ) : !c.boards.length ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-(--pg-line) bg-(--pg-card) p-10 text-center max-w-lg mx-auto gap-4">
            <Cpu size={28} className="text-(--pg-brand)" />
            <h3 className="text-base font-extrabold text-(--pg-ink)">
              No Rooms Registered Yet
            </h3>
            <p className="text-xs text-(--pg-muted)">
              To start controlling your PG, add your first room controller
              (ESP32 board).
            </p>
            <button
              onClick={() => c.setShowAddBoardModal(true)}
              className="rounded-xl bg-(--pg-brand) px-5 py-3 text-xs font-extrabold text-(--pg-onbrand) cursor-pointer transition-colors hover:bg-(--pg-brand-hover)"
            >
              Add Your First Room
            </button>
          </div>
        ) : (
          <>
            <div className="grid min-w-0 gap-4 lg:grid-cols-[280px_minmax(0,1fr)] items-start">
                 <section data-tour="room-controls" className="boards-section-selector min-w-0 rounded-2xl border border-(--pg-line) bg-(--pg-card) p-3 sm:p-5 lg:order-2">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-1">
                  <div className="min-w-0 flex-1">
                    <h2
                      className="text-lg font-extrabold truncate"
                      title={selectedBoard?.name}
                    >
                      {selectedBoard?.name}
                    </h2>
                    <p className="text-xs font-semibold text-(--pg-muted) mt-1">
                      {selectedDevices.length} device
                      {selectedDevices.length === 1 ? "" : "s"}
                    </p>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                    {roomExpanded && c.dashboardViewSwitcherEnabled ? (
                      <div
                        className="flex items-center rounded-xl border border-(--pg-line) bg-(--pg-card) p-0.5"
                        aria-label="Device view options"
                      >
                        <button
                          type="button"
                          onClick={() => c.changeDeviceView("list")}
                          aria-label="List view"
                          aria-pressed={c.deviceView === "list"}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-all cursor-pointer ${
                            c.deviceView === "list"
                              ? "bg-(--pg-deep) text-(--pg-on-deep) lg:bg-(--sidebar-active-bg) lg:text-(--sidebar-active-text)"
                              : "text-(--pg-muted) hover:text-(--pg-ink)"
                          }`}
                        >
                          <List size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => c.changeDeviceView("carousel")}
                          aria-label="Carousel view"
                          aria-pressed={c.deviceView === "carousel"}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-all cursor-pointer ${
                            c.deviceView === "carousel"
                              ? "bg-(--pg-deep) text-(--pg-on-deep) lg:bg-(--sidebar-active-bg) lg:text-(--sidebar-active-text)"
                              : "text-(--pg-muted) hover:text-(--pg-ink)"
                          }`}
                        >
                          <LayoutGrid size={14} aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}

                    {button("Room On", Power, () =>
                      c.boardControl(selectedBoard.id, selectedBoard.name, true),
                    commandBusy)}
                    {button("Room Off", PowerOff, () =>
                      c.boardControl(selectedBoard.id, selectedBoard.name, false),
                    commandBusy)}
                    <button
                      onClick={() => {
                        c.setEditingBoardObj(selectedBoard);
                        c.setShowEditBoardModal(true);
                      }}
                      title="Rename room and devices"
                      aria-label="Rename room and devices"
                      className="inline-flex min-h-[36px] w-9 items-center justify-center rounded-xl border border-(--pg-line) bg-(--pg-card) text-(--pg-muted) hover:border-(--pg-brand-line) hover:text-(--pg-brand) transition-all cursor-pointer lg:hover:border-(--app-page-border) lg:hover:bg-(--app-page-accent-bg) lg:hover:text-(--sidebar-active-text)"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      onClick={() => c.toggleRoomCollapsed(selectedBoard.id)}
                      title={roomExpanded ? "Collapse room" : "Expand room"}
                      aria-label={
                        roomExpanded ? "Collapse room" : "Expand room"
                      }
                      aria-expanded={roomExpanded}
                      className="inline-flex min-h-[36px] w-9 items-center justify-center rounded-xl border border-(--pg-line) bg-(--pg-card) text-(--pg-muted) hover:border-(--pg-brand-line) hover:text-(--pg-brand) transition-all cursor-pointer lg:hover:border-(--app-page-border) lg:hover:bg-(--app-page-accent-bg) lg:hover:text-(--sidebar-active-text)"
                    >
                      <ChevronDown
                        size={15}
                        className={`transition-transform duration-300 ${roomExpanded ? "" : "-rotate-90"}`}
                      />
                    </button>
                  </div>
                </div>

                {roomExpanded && (
                  <>
                    {selectedDevices.length === 0 ? (
                      <p className="py-8 text-center text-xs font-semibold text-(--pg-muted)">
                        No devices in this room.
                      </p>
                    ) : (
                      <div
                        id="device-carousel"
                        ref={c.carouselRef}
                        className={`${
                          c.deviceView === "carousel"
                            ? `flex w-full min-w-0 gap-3 overflow-x-auto overscroll-x-contain pb-1 touch-auto ${isCarouselDragging ? "snap-none" : "snap-x snap-proximity"}`
                            : "grid w-full min-w-0 sm:grid-cols-2 gap-2.5"
                        } ${
                          c.deviceView === "carousel"
                            ? isCarouselDragging
                              ? "cursor-grabbing select-none"
                              : "cursor-grab"
                            : ""
                        }`}
                        aria-label="Local devices carousel"
                        onPointerDown={handleCarouselPointerDown}
                        onPointerMove={handleCarouselPointerMove}
                        onPointerUp={handleCarouselPointerEnd}
                        onPointerCancel={handleCarouselPointerEnd}
                      >
                        {orderedSelectedDevices.map((device) => (
                          <DeviceCard
                            key={device.id}
                            device={device}
                            roomName={selectedBoard.name}
                            boardOnline={isBoardOnline(selectedBoard)}
                            pending={Boolean(c.pending[device.id])}
                            onToggle={() => c.toggleDevice(device)}
                            carousel={c.deviceView === "carousel"}
                            draggable={c.deviceView === "list"}
                            isDragging={draggedDeviceId === String(device.id)}
                            isDragOver={dragOverDeviceId === String(device.id)}
                            onDragStart={handleDeviceDragStart}
                            onDragOver={handleDeviceDragOver}
                            onDrop={handleDeviceDrop}
                            onDragEnd={handleDeviceDragEnd}
                          />
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 mt-2 pt-4 border-t border-(--pg-line)">
                      <span className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-(--pg-muted) mr-1">
                        Property
                      </span>
                      {button("All On", Power, c.turnAllDevicesOn, commandBusy)}
                      {button("All Off", PowerOff, c.turnAllDevicesOff, commandBusy)}
                      {c.deviceView === "carousel" && (
                        <div className="ml-auto flex items-center gap-1.5 sm:hidden">
                          <button
                            type="button"
                            onClick={() => scrollDeviceCarousel(-1)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-(--pg-line) bg-(--pg-card) text-(--pg-muted) transition hover:border-(--pg-brand-line) hover:text-(--pg-brand) lg:hover:border-(--app-page-border) lg:hover:bg-(--app-page-accent-bg) lg:hover:text-(--sidebar-active-text)"
                            aria-label="Previous device"
                            aria-controls="device-carousel"
                          >
                            <ChevronLeft size={16} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => scrollDeviceCarousel(1)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-(--pg-line) bg-(--pg-card) text-(--pg-muted) transition hover:border-(--pg-brand-line) hover:text-(--pg-brand) lg:hover:border-(--app-page-border) lg:hover:bg-(--app-page-accent-bg) lg:hover:text-(--sidebar-active-text)"
                            aria-label="Next device"
                            aria-controls="device-carousel"
                          >
                            <ChevronRight size={16} aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>
              <div className="lg:order-1 min-w-0 max-w-full overflow-hidden rounded-2xl border border-(--pg-line) bg-(--pg-card) p-3">
                <RoomList
                  boards={c.boards}
                  devices={c.devices}
                  selectedId={selectedBoard?.id}
                  onSelect={c.selectBoard}
                />
                <button
                  onClick={() => c.setShowAddBoardModal(true)}
                  className="mt-2 w-full inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-dashed text-xs font-extrabold cursor-pointer"
                >
                  <Plus size={14} />
                  Add Room
                </button>
                {c.hasPresets && (
                  <div className="mt-5 hidden lg:block">
                    <QuickPresets
                      presets={c.presets}
                      isPresetActive={c.isPresetActive}
                      applyPreset={c.applyPreset}
                      deletePreset={c.deletePreset}
                      pending={c.pending}
                    />
                  </div>
                )}
              </div>

            </div>

            {(c.hasPresets || c.hasEnergyHistory) && (
              <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
                {c.hasPresets && (
                  <div className="min-w-0 lg:hidden">
                    <QuickPresets
                      presets={c.presets}
                      isPresetActive={c.isPresetActive}
                      applyPreset={c.applyPreset}
                      deletePreset={c.deletePreset}
                      pending={c.pending}
                    />
                  </div>
                )}
                {c.hasEnergyHistory && <div className="min-w-0 lg:col-span-2"><EnergyPanel dailyRows={c.dailyRows} /></div>}
              </div>
            )}

            <div className="mt-4">
              <ActivityFeed logs={c.todayLogs} deviceRoom={c.deviceRoom} />
            </div>
          </>
        )}
      </div>

      <AddBoardModal
        showAddBoardModal={c.showAddBoardModal}
        setShowAddBoardModal={c.setShowAddBoardModal}
        boardIdentifier={c.boardIdentifier}
        setBoardIdentifier={c.setBoardIdentifier}
        boardName={c.boardName}
        setBoardName={c.setBoardName}
        addBoard={c.addBoard}
      />
      <EditBoardModal
        showEditBoardModal={c.showEditBoardModal}
        setShowEditBoardModal={c.setShowEditBoardModal}
        editingBoardObj={c.editingBoardObj}
        editingBoardDevices={
          c.editingBoardObj ? c.getDevicesForBoard(c.editingBoardObj.id) : []
        }
        saveFullBoardEdit={c.saveFullBoardEdit}
      />
      <VoiceControl
        devices={c.devices}
        boards={c.boards}
        presets={c.presets}
        applyPreset={c.applyPreset}
        controlDevice={c.controlDevice}
        controlAll={c.controlAll}
        onToast={c.showToast}
      />
      <Toast message={c.toast} onClose={() => c.showToast("")} />
    </>
  );
}
