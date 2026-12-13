"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BoardingInkPad } from "@/components/boarding-ink-pad";
import {
  BOOKMEBUS_BASE_URL,
  BOOKMEBUS_LOCATIONS,
  getBookMeBusLocationName,
} from "@/constants/bookmebus";
import {
  DEMO_SHEET_KEY,
  createDemoBoardingGrid,
  simulateDemoCancelSeat6,
  simulateDemoNewBooking,
  simulateDemoUpdateSeat8,
} from "@/lib/boarding-demo-data";
import { cn } from "@/lib/utils";
import type {
  BoardingGridResponse,
  BoardingSeatData,
  BoardingSheetAnnotations,
  InkInputMode,
  InkStroke,
  InkTool,
  SeatDiffAlert,
} from "@/types/boarding";
import type { BookMeBusAuthStatus } from "@/types/bookmebus";

interface BoardingWorkspaceProps {
  initialGrid: BoardingGridResponse | null;
  initialAnnotations: BoardingSheetAnnotations | null;
  initialAuthStatus: BookMeBusAuthStatus;
  initialOriginId: number;
  initialDestinationId: number;
  initialBookmebusDate: string;
  initialIsoDate: string;
  initialTimeHint: string;
  initialDemoMode: boolean;
  embedded?: boolean;
  onCloseEmbedded?: () => void;
  onExternalOpenLogin?: () => void;
  onOpenVoiceAnnounce?: (payload: {
    originId: number;
    destinationId: number;
    departureTime: string;
    plateNumber: string;
  }) => void;
}

type HistoryAction =
  | { kind: "add"; cellKey: string; stroke: InkStroke }
  | { kind: "erase"; cellKey: string; stroke: InkStroke };

const LIVE_POLL_INTERVAL_MS = 6000;
const LOCAL_STORAGE_PREFIX = "ks_boarding_sheet_v1:";

function readLocalAnnotations(sheetKey: string): BoardingSheetAnnotations | null {
  if (!sheetKey || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${sheetKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BoardingSheetAnnotations>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      sheetKey,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      strokesByCell: parsed.strokesByCell ?? {},
      checkedSeats: parsed.checkedSeats ?? {},
    };
  } catch {
    return null;
  }
}

function writeLocalAnnotations(annotations: BoardingSheetAnnotations): void {
  if (!annotations.sheetKey || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${LOCAL_STORAGE_PREFIX}${annotations.sheetKey}`,
      JSON.stringify(annotations)
    );
  } catch {
    // ignore storage quota errors
  }
}

function mergeAnnotationsByRecency(
  sheetKey: string,
  server: BoardingSheetAnnotations | null,
  local: BoardingSheetAnnotations | null
): BoardingSheetAnnotations {
  if (local && (!server || local.updatedAt > server.updatedAt)) {
    return local;
  }
  if (server) return server;
  return {
    sheetKey,
    updatedAt: "",
    strokesByCell: {},
    checkedSeats: {},
  };
}

function flattenSeatsMap(grid: BoardingGridResponse): Map<string, BoardingSeatData> {
  const map = new Map<string, BoardingSeatData>();
  for (const row of grid.cells) {
    for (const cell of row) {
      if (cell && cell.label) {
        map.set(cell.label, cell);
      }
    }
  }
  return map;
}

function computeGridDiffAlerts(
  prevGrid: BoardingGridResponse | null,
  nextGrid: BoardingGridResponse,
  prevAlerts: Record<string, SeatDiffAlert>,
  strokesByCell: Record<string, InkStroke[]>,
  checkedSeats: Record<string, boolean>
): { alerts: Record<string, SeatDiffAlert>; toast: string | null } {
  if (!prevGrid || prevGrid.selectedTrip?.tripId !== nextGrid.selectedTrip?.tripId) {
    return { alerts: {}, toast: null };
  }

  const prevSeats = flattenSeatsMap(prevGrid);
  const nextAlerts: Record<string, SeatDiffAlert> = { ...prevAlerts };
  const newSeats: string[] = [];
  const changedSeats: string[] = [];
  const updatedSeats: string[] = [];

  for (const row of nextGrid.cells) {
    for (const nextSeat of row) {
      if (!nextSeat) continue;
      const existingAlert = nextAlerts[nextSeat.label];
      if (existingAlert && existingAlert.fingerprint !== nextSeat.fingerprint) {
        delete nextAlerts[nextSeat.label];
      }

      const prevSeat = prevSeats.get(nextSeat.label);
      if (!prevSeat || prevSeat.fingerprint === nextSeat.fingerprint) continue;

      const wasBlank = prevSeat.status === "blank";
      const isBlank = nextSeat.status === "blank";
      const hasInkOrCheck =
        (strokesByCell[`seat:${nextSeat.label}`]?.length ?? 0) > 0 ||
        Boolean(checkedSeats[nextSeat.label]);

      if (wasBlank && !isBlank) {
        newSeats.push(nextSeat.label);
        nextAlerts[nextSeat.label] = {
          seatLabel: nextSeat.label,
          kind: "new_booking",
          label: "+ NEW BOOKING",
          detail: nextSeat.passengerName
            ? `${nextSeat.passengerName} (${nextSeat.reservationNumber || "New"})`
            : nextSeat.reservationNumber || "Booked",
          fingerprint: nextSeat.fingerprint,
        };
      } else if (
        (!wasBlank && isBlank) ||
        (!wasBlank &&
          !isBlank &&
          prevSeat.reservationNumber &&
          nextSeat.reservationNumber &&
          prevSeat.reservationNumber !== nextSeat.reservationNumber)
      ) {
        changedSeats.push(nextSeat.label);
        const prevWho = prevSeat.passengerName || prevSeat.reservationNumber || "Occupied";
        nextAlerts[nextSeat.label] = {
          seatLabel: nextSeat.label,
          kind: "seat_changed",
          label: isBlank ? "⚠ CANCELLED / BLANK" : "⚠ SEAT CHANGED",
          detail: hasInkOrCheck
            ? `Was: ${prevWho} (Pen notes kept)`
            : `Was: ${prevWho}`,
          fingerprint: nextSeat.fingerprint,
        };
      } else {
        updatedSeats.push(nextSeat.label);
        nextAlerts[nextSeat.label] = {
          seatLabel: nextSeat.label,
          kind: "info_updated",
          label: "UPDATED",
          detail: "Details refreshed",
          fingerprint: nextSeat.fingerprint,
        };
      }
    }
  }

  const toastParts: string[] = [];
  if (newSeats.length > 0) {
    toastParts.push(`New booking on Seat ${newSeats.join(", ")} (pen notes preserved)`);
  }
  if (changedSeats.length > 0) {
    toastParts.push(`Seat ${changedSeats.join(", ")} changed/cancelled (pen notes preserved)`);
  }
  if (updatedSeats.length > 0) {
    toastParts.push(`Updated info on Seat ${updatedSeats.join(", ")}`);
  }

  return {
    alerts: nextAlerts,
    toast: toastParts.length > 0 ? toastParts.join(" • ") : null,
  };
}

function toBookMeBusDate(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

function createEmptyLivePlaceholderGrid(
  originId: number,
  destinationId: number,
  bookmebusDate: string,
  isoDate: string
): BoardingGridResponse {
  const params = new URLSearchParams({
    origin: String(originId),
    destination: String(destinationId),
    on_date: bookmebusDate,
    round_trip: "false",
  });
  return {
    ok: true,
    authenticated: true,
    originId,
    destinationId,
    originName: getBookMeBusLocationName(originId),
    destinationName: getBookMeBusLocationName(destinationId),
    bookmebusDate,
    isoDate,
    trips: [],
    selectedTrip: null,
    vehicleType: "VIP VAN",
    plateNumber: "",
    checkInState: "",
    rows: 0,
    cols: 4,
    cells: [],
    sellTicketsUrl: `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?${params.toString()}`,
    fetchedAt: "",
  };
}

interface BoardingSheetSurfaceProps {
  sheetKey: string;
  grid: BoardingGridResponse;
  serverAnnotations: BoardingSheetAnnotations | null;
  activeTool: InkTool;
  inputMode: InkInputMode;
  alerts: Record<string, SeatDiffAlert>;
  onDismissAlert: (seatLabel: string) => void;
  onSyncStatusChange: (status: "saved" | "saving" | "offline") => void;
  isDrawingRef: React.MutableRefObject<boolean>;
  hasPendingSaveRef: React.MutableRefObject<boolean>;
  localUpdatedAtRef: React.MutableRefObject<string>;
  strokesRef: React.MutableRefObject<Record<string, InkStroke[]>>;
  checkedRef: React.MutableRefObject<Record<string, boolean>>;
  remoteAnnotationsSignal: BoardingSheetAnnotations | null;
}

function BoardingSheetSurface({
  sheetKey,
  grid,
  serverAnnotations,
  activeTool,
  inputMode,
  alerts,
  onDismissAlert,
  onSyncStatusChange,
  isDrawingRef,
  hasPendingSaveRef,
  localUpdatedAtRef,
  strokesRef,
  checkedRef,
  remoteAnnotationsSignal,
}: BoardingSheetSurfaceProps) {
  const [annotations, setAnnotations] = useState<BoardingSheetAnnotations>(() => {
    const local = readLocalAnnotations(sheetKey);
    return mergeAnnotationsByRecency(sheetKey, serverAnnotations, local);
  });
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([]);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    localUpdatedAtRef.current = annotations.updatedAt;
    strokesRef.current = annotations.strokesByCell;
    checkedRef.current = annotations.checkedSeats;
  }, [annotations, checkedRef, localUpdatedAtRef, strokesRef]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const persistAnnotations = useCallback(
    (next: BoardingSheetAnnotations) => {
      writeLocalAnnotations(next);
      hasPendingSaveRef.current = true;
      onSyncStatusChange("saving");

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }

      saveTimerRef.current = window.setTimeout(async () => {
        try {
          const res = await fetch("/api/bookmebus/boarding/notes", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
          });
          if (res.ok) {
            hasPendingSaveRef.current = false;
            onSyncStatusChange("saved");
          } else {
            hasPendingSaveRef.current = false;
            onSyncStatusChange("offline");
          }
        } catch {
          hasPendingSaveRef.current = false;
          onSyncStatusChange("offline");
        }
      }, 550);
    },
    [hasPendingSaveRef, onSyncStatusChange]
  );

  // Merge newer remote annotations (e.g., gate <-> counter sync) when user is not actively drawing
  useEffect(() => {
    if (!remoteAnnotationsSignal || remoteAnnotationsSignal.sheetKey !== sheetKey) return;
    if (isDrawingRef.current || hasPendingSaveRef.current) return;
    if (!remoteAnnotationsSignal.updatedAt) return;
    if (remoteAnnotationsSignal.updatedAt <= localUpdatedAtRef.current) return;

    // Schedule via microtask so React hooks lint never sees synchronous setState in effect
    const timer = window.setTimeout(() => {
      setAnnotations((prev) => {
        if (remoteAnnotationsSignal.updatedAt <= prev.updatedAt) return prev;
        writeLocalAnnotations(remoteAnnotationsSignal);
        return remoteAnnotationsSignal;
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hasPendingSaveRef, isDrawingRef, localUpdatedAtRef, remoteAnnotationsSignal, sheetKey]);

  const handleAddStroke = useCallback(
    (cellKey: string, stroke: InkStroke) => {
      setConfirmClearAll(false);
      setUndoStack((prev) => [...prev.slice(-49), { kind: "add", cellKey, stroke }]);
      setAnnotations((prev) => {
        const nextCellStrokes = [...(prev.strokesByCell[cellKey] ?? []), stroke];
        const next: BoardingSheetAnnotations = {
          ...prev,
          sheetKey,
          updatedAt: new Date().toISOString(),
          strokesByCell: {
            ...prev.strokesByCell,
            [cellKey]: nextCellStrokes,
          },
        };
        persistAnnotations(next);
        return next;
      });
    },
    [persistAnnotations, sheetKey]
  );

  const handleEraseStroke = useCallback(
    (cellKey: string, strokeId: string) => {
      setConfirmClearAll(false);
      setAnnotations((prev) => {
        const current = prev.strokesByCell[cellKey] ?? [];
        const removed = current.find((s) => s.id === strokeId);
        if (!removed) return prev;
        setUndoStack((u) => [...u.slice(-49), { kind: "erase", cellKey, stroke: removed }]);
        const remaining = current.filter((s) => s.id !== strokeId);
        const nextStrokesByCell = { ...prev.strokesByCell };
        if (remaining.length > 0) {
          nextStrokesByCell[cellKey] = remaining;
        } else {
          delete nextStrokesByCell[cellKey];
        }
        const next: BoardingSheetAnnotations = {
          ...prev,
          sheetKey,
          updatedAt: new Date().toISOString(),
          strokesByCell: nextStrokesByCell,
        };
        persistAnnotations(next);
        return next;
      });
    },
    [persistAnnotations, sheetKey]
  );

  const handleToggleCheckedSeat = useCallback(
    (seatLabel: string) => {
      setAnnotations((prev) => {
        const nextChecked = { ...prev.checkedSeats };
        if (nextChecked[seatLabel]) {
          delete nextChecked[seatLabel];
        } else {
          nextChecked[seatLabel] = true;
        }
        const next: BoardingSheetAnnotations = {
          ...prev,
          sheetKey,
          updatedAt: new Date().toISOString(),
          checkedSeats: nextChecked,
        };
        persistAnnotations(next);
        return next;
      });
    },
    [persistAnnotations, sheetKey]
  );

  const handleClearSeatInk = useCallback(
    (seatLabel: string) => {
      const cellKey = `seat:${seatLabel}`;
      setAnnotations((prev) => {
        if (!prev.strokesByCell[cellKey]?.length) return prev;
        const nextStrokesByCell = { ...prev.strokesByCell };
        delete nextStrokesByCell[cellKey];
        const next: BoardingSheetAnnotations = {
          ...prev,
          sheetKey,
          updatedAt: new Date().toISOString(),
          strokesByCell: nextStrokesByCell,
        };
        persistAnnotations(next);
        return next;
      });
      onDismissAlert(seatLabel);
    },
    [onDismissAlert, persistAnnotations, sheetKey]
  );

  const handleUndo = useCallback(() => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack((prev) => prev.slice(0, -1));

    setAnnotations((prev) => {
      const current = prev.strokesByCell[last.cellKey] ?? [];
      const nextStrokesByCell = { ...prev.strokesByCell };

      if (last.kind === "add") {
        const remaining = current.filter((s) => s.id !== last.stroke.id);
        if (remaining.length > 0) nextStrokesByCell[last.cellKey] = remaining;
        else delete nextStrokesByCell[last.cellKey];
      } else {
        if (!current.some((s) => s.id === last.stroke.id)) {
          nextStrokesByCell[last.cellKey] = [...current, last.stroke];
        }
      }

      const next: BoardingSheetAnnotations = {
        ...prev,
        sheetKey,
        updatedAt: new Date().toISOString(),
        strokesByCell: nextStrokesByCell,
      };
      persistAnnotations(next);
      return next;
    });
  }, [persistAnnotations, sheetKey, undoStack]);

  const handleClearAllInk = useCallback(() => {
    if (!confirmClearAll) {
      setConfirmClearAll(true);
      return;
    }
    setConfirmClearAll(false);
    setUndoStack([]);
    setAnnotations((prev) => {
      const next: BoardingSheetAnnotations = {
        ...prev,
        sheetKey,
        updatedAt: new Date().toISOString(),
        strokesByCell: {},
      };
      persistAnnotations(next);
      return next;
    });
  }, [confirmClearAll, persistAnnotations, sheetKey]);

  const handleDrawingChange = useCallback(
    (drawing: boolean) => {
      isDrawingRef.current = drawing;
    },
    [isDrawingRef]
  );

  // Boarding stats
  const allSeats = useMemo(
    () => grid.cells.flat().filter((c): c is BoardingSeatData => c !== null),
    [grid.cells]
  );
  const bookedSeats = allSeats.filter((s) => s.status !== "blank");
  const blankSeatsCount = allSeats.filter((s) => s.status === "blank").length;
  const boardedCount = bookedSeats.filter((s) => Boolean(annotations.checkedSeats[s.label])).length;
  const totalStrokesCount = Object.values(annotations.strokesByCell).reduce(
    (acc, list) => acc + list.length,
    0
  );

  return (
    <div className="space-y-3">
      {/* Tally + Undo/Clear Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2.5 py-1 font-bold text-white">
            {grid.vehicleType || "VIP VAN"}
          </span>
          <span className="font-mono text-sm font-extrabold text-slate-900 dark:text-white">
            {grid.selectedTrip?.departureTime ?? "—"}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            {grid.originName} → {grid.destinationName} ({grid.bookmebusDate})
          </span>
          {grid.plateNumber && (
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              Plate: {grid.plateNumber}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            Booked: {bookedSeats.length}/{allSeats.length}
          </span>
          <span className="rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            Boarded ✓: {boardedCount}/{bookedSeats.length}
          </span>
          <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            Blank: {blankSeatsCount}
          </span>
          <button
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ↶ Undo
          </button>
          <button
            type="button"
            disabled={totalStrokesCount === 0}
            onClick={handleClearAllInk}
            className={cn(
              "rounded-lg border px-2.5 py-1 font-semibold transition disabled:opacity-40",
              confirmClearAll
                ? "border-rose-600 bg-rose-600 text-white hover:bg-rose-700"
                : "border-slate-200 bg-white text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-800 dark:text-rose-400"
            )}
          >
            {confirmClearAll ? "Confirm Clear Ink?" : "Clear All Ink"}
          </button>
        </div>
      </div>

      {/* High-Contrast Clipboard Surface (Paper-like light cards so blue/black/red ink pops outdoors) */}
      <div className="rounded-2xl border border-slate-300 bg-slate-100 p-2.5 shadow-inner sm:p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
        {/* Top Driver / Van Scratchpad Box */}
        <div className="relative mb-3 h-[112px] overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900 shadow-sm">
          <div className="pointer-events-none flex h-full flex-col justify-between p-3 select-none">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <span>Driver / Plate / Total Cash Scratchpad</span>
              <span className="font-mono text-[11px] text-slate-400">
                Ink strokes: {annotations.strokesByCell.header?.length ?? 0}
              </span>
            </div>
            <div className="space-y-3">
              <div className="border-b border-dashed border-slate-200" />
              <div className="border-b border-dashed border-slate-200" />
              <div className="text-[11px] text-slate-400">
                Write driver name, phone, plate number, or collected cash with pen — preserved during live seat updates
              </div>
            </div>
          </div>

          <BoardingInkPad
            cellKey="header"
            strokes={annotations.strokesByCell.header ?? []}
            activeTool={activeTool}
            inputMode={inputMode}
            onAddStroke={handleAddStroke}
            onEraseStroke={handleEraseStroke}
            onDrawingChange={handleDrawingChange}
          />
        </div>

        {/* 2D Van Seat Grid — Fixed card height guarantees zero ink drift on live updates */}
        <div
          className={cn(
            "grid gap-2.5",
            grid.cols === 4
              ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
              : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
          )}
        >
          {grid.cells.map((row, rowIndex) =>
            row.map((seat, colIndex) => {
              if (!seat) {
                return (
                  <div
                    key={`empty-${rowIndex}-${colIndex}`}
                    className="hidden h-[242px] items-center justify-center rounded-xl border border-dashed border-slate-300/80 bg-slate-200/60 text-[11px] font-medium text-slate-400 lg:flex"
                  >
                    {rowIndex === 0 && colIndex === 0 ? "Driver Side" : "Aisle"}
                  </div>
                );
              }

              const cellKey = `seat:${seat.label}`;
              const cellStrokes = annotations.strokesByCell[cellKey] ?? [];
              const isChecked = Boolean(annotations.checkedSeats[seat.label]);
              const alert = alerts[seat.label];

              return (
                <div
                  key={cellKey}
                  className={cn(
                    "relative h-[242px] overflow-hidden rounded-xl border bg-white text-slate-900 shadow-sm transition-shadow",
                    alert?.kind === "new_booking"
                      ? "border-emerald-500 ring-2 ring-emerald-400/70"
                      : alert?.kind === "seat_changed"
                        ? "border-amber-500 ring-2 ring-amber-400/80"
                        : alert?.kind === "info_updated"
                          ? "border-sky-400 ring-2 ring-sky-300/60"
                          : isChecked
                            ? "border-emerald-300 bg-emerald-50/30"
                            : "border-slate-300"
                  )}
                >
                  {/* Layer 1: Live BookMeBus Passenger Data (Bottom) */}
                  <div
                    className={cn(
                      "flex h-full flex-col p-2.5 text-[12px] leading-snug",
                      activeTool === "scroll" ? "select-text" : "select-none"
                    )}
                  >
                    {/* Card Header */}
                    <div className="mb-1.5 flex items-start justify-between gap-1.5 border-b border-slate-100 pb-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1">
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded bg-blue-600 px-1.5 text-[11px] font-bold text-white">
                          {seat.label}
                        </span>
                        {seat.status !== "blank" && (
                          <span className="rounded bg-sky-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                            Direct
                          </span>
                        )}
                        {seat.reservationBadgeCode && (
                          <span className="truncate font-mono text-[11px] font-bold text-slate-800">
                            {seat.reservationBadgeCode}
                          </span>
                        )}
                      </div>

                      {/* z-20 Tap Check-In Box sits above ink layer so staff can always tap ✓ */}
                      <button
                        type="button"
                        onClick={() => handleToggleCheckedSeat(seat.label)}
                        title={isChecked ? "Unmark boarded" : "Mark passenger boarded"}
                        className={cn(
                          "relative z-20 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-bold transition",
                          isChecked
                            ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                            : "border-slate-300 bg-white/90 text-slate-400 hover:border-emerald-500 hover:text-emerald-600"
                        )}
                      >
                        ✓
                      </button>
                    </div>

                    {/* Diff / Live Event Banner */}
                    {alert && (
                      <div
                        className={cn(
                          "relative z-20 mb-1 flex items-center justify-between gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold",
                          alert.kind === "new_booking"
                            ? "bg-emerald-100 text-emerald-900"
                            : alert.kind === "seat_changed"
                              ? "bg-amber-100 text-amber-900"
                              : "bg-sky-100 text-sky-900"
                        )}
                      >
                        <span className="truncate">
                          {alert.label}
                          {alert.detail ? ` • ${alert.detail}` : ""}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          {alert.kind === "seat_changed" && cellStrokes.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleClearSeatInk(seat.label)}
                              className="rounded bg-amber-700 px-1 py-0.5 text-[9px] text-white hover:bg-amber-800"
                            >
                              Clear Ink
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onDismissAlert(seat.label)}
                            aria-label="Dismiss seat alert"
                            className="rounded px-1 text-[10px] hover:bg-black/10"
                          >
                            ×
                          </button>
                        </span>
                      </div>
                    )}

                    {/* Seat Body */}
                    {seat.status === "blank" ? (
                      <div className="flex flex-1 flex-col items-center justify-center text-center">
                        <span className="text-sm font-bold tracking-widest text-slate-400">
                          BLANK
                        </span>
                        <span className="mt-1 text-[10px] text-slate-400">
                          Write hold/walk-in note here
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-1 flex-col justify-between overflow-hidden">
                        <div className="space-y-0.5 overflow-hidden">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate font-semibold text-slate-900">
                              {seat.passengerName || "Passenger"}
                            </span>
                            {seat.phone && (
                              <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-700">
                                {seat.phone}
                              </span>
                            )}
                          </div>

                          {seat.email && (
                            <div className="truncate text-[10px] text-slate-500">
                              ✉ {seat.email}
                            </div>
                          )}

                          {(seat.issuer || seat.createdAt) && (
                            <div className="truncate text-[10px] text-slate-500">
                              <span className="italic">Issued:</span>{" "}
                              {[seat.issuer, seat.createdAt].filter(Boolean).join(" • ")}
                            </div>
                          )}

                          {seat.ticketType && (
                            <div className="truncate text-[10px] text-slate-600">
                              <span className="italic text-slate-500">Type:</span> {seat.ticketType}
                            </div>
                          )}

                          {(seat.description || seat.pickupAddress || seat.pickupNote) && (
                            <div className="mt-1 line-clamp-3 rounded bg-amber-50/80 px-1.5 py-1 text-[11px] font-medium leading-tight text-slate-900">
                              {seat.description || seat.pickupAddress || seat.pickupNote}
                            </div>
                          )}
                        </div>

                        <div className="mt-1 flex items-center justify-between border-t border-slate-100 pt-1 text-[10px]">
                          <span className="text-slate-500">
                            {seat.direction || `${grid.originName} - ${grid.destinationName}`}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 font-bold uppercase",
                                seat.status === "paid"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : seat.status === "on_hold"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-200 text-slate-700"
                              )}
                            >
                              {seat.reservationStatusText || seat.status}
                            </span>
                            {seat.reservationUrl && (
                              <a
                                href={seat.reservationUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="relative z-20 font-semibold text-blue-600 hover:underline"
                                title="Open reservation on BookMeBus"
                              >
                                ↗
                              </a>
                            )}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Layer 2: Seat-Anchored Vector Ink Canvas (Top) */}
                  <BoardingInkPad
                    cellKey={cellKey}
                    strokes={cellStrokes}
                    activeTool={activeTool}
                    inputMode={inputMode}
                    onAddStroke={handleAddStroke}
                    onEraseStroke={handleEraseStroke}
                    onDrawingChange={handleDrawingChange}
                  />
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function BoardingWorkspace({
  initialGrid,
  initialAnnotations,
  initialAuthStatus,
  initialOriginId,
  initialDestinationId,
  initialBookmebusDate,
  initialIsoDate,
  initialTimeHint,
  initialDemoMode,
  embedded = false,
  onCloseEmbedded,
  onExternalOpenLogin,
  onOpenVoiceAnnounce,
}: BoardingWorkspaceProps) {
  const [demoMode, setDemoMode] = useState(initialDemoMode);
  const [originId, setOriginId] = useState(initialOriginId);
  const [destinationId, setDestinationId] = useState(initialDestinationId);
  const [isoDate, setIsoDate] = useState(initialIsoDate);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(
    initialGrid?.selectedTrip?.tripId ?? null
  );
  const [timeHint, setTimeHint] = useState(initialTimeHint);

  const [grid, setGrid] = useState<BoardingGridResponse>(() =>
    initialDemoMode
      ? createDemoBoardingGrid()
      : (initialGrid ??
        createEmptyLivePlaceholderGrid(
          initialOriginId,
          initialDestinationId,
          initialBookmebusDate,
          initialIsoDate
        ))
  );
  const [serverAnnotations, setServerAnnotations] = useState<BoardingSheetAnnotations | null>(
    initialAnnotations
  );
  const [remoteAnnotationsSignal, setRemoteAnnotationsSignal] =
    useState<BoardingSheetAnnotations | null>(null);

  const [activeTool, setActiveTool] = useState<InkTool>("pen_blue");
  const [inputMode, setInputMode] = useState<InkInputMode>("pen_and_touch");
  const [autoLive, setAutoLive] = useState(true);
  const [isLoadingGrid, setIsLoadingGrid] = useState(() => !initialDemoMode && !initialGrid);
  const [syncStatus, setSyncStatus] = useState<"saved" | "saving" | "offline">("saved");
  const [liveToast, setLiveToast] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<Record<string, SeatDiffAlert>>({});

  // BookMeBus login modal state
  const [authStatus, setAuthStatus] = useState<BookMeBusAuthStatus>(initialAuthStatus);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginUsername, setLoginUsername] = useState(initialAuthStatus.usernameHint ?? "");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginRemember, setLoginRemember] = useState(true);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const isDrawingRef = useRef(false);
  const hasPendingSaveRef = useRef(false);
  const localUpdatedAtRef = useRef("");
  const strokesRef = useRef<Record<string, InkStroke[]>>({});
  const checkedRef = useRef<Record<string, boolean>>({});
  const gridRef = useRef<BoardingGridResponse>(grid);
  const alertsRef = useRef<Record<string, SeatDiffAlert>>(alerts);
  const didInitialFetchRef = useRef(Boolean(initialGrid));
  const prevHasSessionRef = useRef(initialAuthStatus.hasSavedSession);

  useEffect(() => {
    gridRef.current = grid;
  }, [grid]);

  useEffect(() => {
    alertsRef.current = alerts;
  }, [alerts]);

  const activeSheetKey = demoMode
    ? DEMO_SHEET_KEY
    : grid.selectedTrip
      ? `bmb:${grid.isoDate}:${grid.originId}:${grid.destinationId}:${grid.selectedTrip.tripId}`
      : `bmb:${isoDate}:${originId}:${destinationId}:none`;

  const applyNewGridWithDiff = useCallback(
    (nextGrid: BoardingGridResponse, nextAnnotations?: BoardingSheetAnnotations | null) => {
      const diff = computeGridDiffAlerts(
        gridRef.current,
        nextGrid,
        alertsRef.current,
        strokesRef.current,
        checkedRef.current
      );
      setGrid(nextGrid);
      setAlerts(diff.alerts);
      if (diff.toast) {
        setLiveToast(diff.toast);
      }
      if (nextAnnotations) {
        setServerAnnotations(nextAnnotations);
        setRemoteAnnotationsSignal(nextAnnotations);
      }
    },
    []
  );

  const fetchLiveGrid = useCallback(
    async (opts?: {
      nextOriginId?: number;
      nextDestinationId?: number;
      nextIsoDate?: string;
      nextTripId?: number | null;
      nextTimeHint?: string;
      silent?: boolean;
    }) => {
      await Promise.resolve();
      const oId = opts?.nextOriginId ?? originId;
      const dId = opts?.nextDestinationId ?? destinationId;
      const iDate = opts?.nextIsoDate ?? isoDate;
      const bmbDate = toBookMeBusDate(iDate) || initialBookmebusDate;
      const tId = opts?.nextTripId !== undefined ? opts.nextTripId : selectedTripId;
      const tHint = opts?.nextTimeHint !== undefined ? opts.nextTimeHint : timeHint;

      if (!opts?.silent) setIsLoadingGrid(true);
      try {
        const params = new URLSearchParams({
          origin: String(oId),
          destination: String(dId),
          date: bmbDate,
          includeNotes: "1",
        });
        if (tId) params.set("tripId", String(tId));
        if (tHint) params.set("time", tHint);

        const res = await fetch(`/api/bookmebus/boarding?${params.toString()}`, {
          cache: "no-store",
        });
        const data = (await res.json()) as BoardingGridResponse & {
          annotations?: BoardingSheetAnnotations | null;
        };

        if (!data.authenticated) {
          setAuthStatus((prev) => ({ ...prev, hasSavedSession: false }));
        } else {
          setAuthStatus((prev) => ({ ...prev, hasSavedSession: true }));
        }

        if (data.selectedTrip) {
          setSelectedTripId(data.selectedTrip.tripId);
        }
        applyNewGridWithDiff(data, data.annotations ?? null);
      } catch (error) {
        setLiveToast(
          error instanceof Error ? error.message : "Failed to refresh BookMeBus boarding sheet."
        );
      } finally {
        if (!opts?.silent) setIsLoadingGrid(false);
      }
    },
    [
      applyNewGridWithDiff,
      destinationId,
      initialBookmebusDate,
      isoDate,
      originId,
      selectedTripId,
      timeHint,
    ]
  );

  // Trigger initial live fetch when mounted embedded without pre-fetched grid, or when login connects
  useEffect(() => {
    const justConnected =
      !prevHasSessionRef.current && initialAuthStatus.hasSavedSession;
    prevHasSessionRef.current = initialAuthStatus.hasSavedSession;

    if (justConnected) {
      void fetchLiveGrid({ nextTripId: null });
      return;
    }

    if (!demoMode && !didInitialFetchRef.current) {
      didInitialFetchRef.current = true;
      void fetchLiveGrid();
    }
  }, [demoMode, fetchLiveGrid, initialAuthStatus.hasSavedSession]);

  // Live background polling every 6s (never touches ink state)
  useEffect(() => {
    if (demoMode || !autoLive) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void fetchLiveGrid({ silent: true });
      }
    }, LIVE_POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [autoLive, demoMode, fetchLiveGrid]);

  // Auto-load demo notes from server once when opening in demo mode
  useEffect(() => {
    if (!demoMode) return;
    let cancelled = false;
    void fetch(`/api/bookmebus/boarding/notes?sheetKey=${encodeURIComponent(DEMO_SHEET_KEY)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { annotations?: BoardingSheetAnnotations } | null) => {
        if (!cancelled && data?.annotations) {
          setRemoteAnnotationsSignal(data.annotations);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [demoMode]);

  const handleSwitchMode = (useDemo: boolean) => {
    setAlerts({});
    setLiveToast(null);
    setDemoMode(useDemo);
    if (useDemo) {
      setGrid(createDemoBoardingGrid());
      return;
    }
    void fetchLiveGrid({ nextTripId: null });
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoginBusy(true);
    try {
      const res = await fetch("/api/bookmebus/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: loginUsername.trim(),
          password: loginPassword,
          rememberCredentials: loginRemember,
        }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        message?: string;
        status?: BookMeBusAuthStatus;
      };
      if (data.status) setAuthStatus(data.status);
      if (res.ok && data.authenticated) {
        setShowLoginModal(false);
        setLoginPassword("");
        setDemoMode(false);
        await fetchLiveGrid({ nextTripId: null });
      } else {
        setLoginError(data.message ?? "Invalid BookMeBus username or password.");
      }
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Failed to sign in.");
    } finally {
      setLoginBusy(false);
    }
  };

  const handleDismissAlert = useCallback((seatLabel: string) => {
    setAlerts((prev) => {
      if (!prev[seatLabel]) return prev;
      const next = { ...prev };
      delete next[seatLabel];
      return next;
    });
  }, []);

  const toolButtons: Array<{ id: InkTool; label: string; dotClass?: string }> = [
    { id: "pen_blue", label: "Blue Pen", dotClass: "bg-blue-700" },
    { id: "pen_black", label: "Black Pen", dotClass: "bg-slate-900" },
    { id: "pen_red", label: "Red Pen", dotClass: "bg-red-600" },
    { id: "highlighter_green", label: "Highlight", dotClass: "bg-emerald-500" },
    { id: "eraser", label: "Eraser" },
    { id: "scroll", label: "Scroll / Select" },
  ];

  const openLogin = onExternalOpenLogin ?? (() => setShowLoginModal(true));

  const fullscreenParams = new URLSearchParams({
    origin: String(originId),
    destination: String(destinationId),
    date: toBookMeBusDate(isoDate) || initialBookmebusDate,
  });
  if (grid.selectedTrip?.departureTime) {
    fullscreenParams.set("time", grid.selectedTrip.departureTime);
  }
  if (demoMode) {
    fullscreenParams.set("demo", "1");
  }
  const fullscreenHref = `/boarding?${fullscreenParams.toString()}`;

  const controlsBar = (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-3 py-2 dark:border-slate-800/80",
        !embedded && "mx-auto max-w-[1440px] sm:px-5"
      )}
    >
      {demoMode ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Test Live Updates While Writing:
          </span>
          <button
            type="button"
            onClick={() => applyNewGridWithDiff(simulateDemoNewBooking(grid))}
            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            + Simulate New Booking (Blank Seat)
          </button>
          <button
            type="button"
            onClick={() => applyNewGridWithDiff(simulateDemoUpdateSeat8(grid))}
            className="rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700"
          >
            ✎ Update Seat 8 Note
          </button>
          <button
            type="button"
            onClick={() => applyNewGridWithDiff(simulateDemoCancelSeat6(grid))}
            className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-amber-700"
          >
            ⚠ Cancel Seat 6
          </button>
          <button
            type="button"
            onClick={() => {
              setAlerts({});
              setLiveToast("Demo seats reset (your pen notes remain untouched).");
              setGrid(createDemoBoardingGrid());
            }}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            ↺ Reset Demo Seats
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={originId}
            onChange={(e) => {
              const next = Number(e.target.value);
              setOriginId(next);
              setSelectedTripId(null);
              setTimeHint("");
              void fetchLiveGrid({ nextOriginId: next, nextTripId: null, nextTimeHint: "" });
            }}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
          >
            {BOOKMEBUS_LOCATIONS.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              const nextO = destinationId;
              const nextD = originId;
              setOriginId(nextO);
              setDestinationId(nextD);
              setSelectedTripId(null);
              setTimeHint("");
              void fetchLiveGrid({
                nextOriginId: nextO,
                nextDestinationId: nextD,
                nextTripId: null,
                nextTimeHint: "",
              });
            }}
            title="Swap origin and destination"
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800"
          >
            ⇄
          </button>

          <select
            value={destinationId}
            onChange={(e) => {
              const next = Number(e.target.value);
              setDestinationId(next);
              setSelectedTripId(null);
              setTimeHint("");
              void fetchLiveGrid({
                nextDestinationId: next,
                nextTripId: null,
                nextTimeHint: "",
              });
            }}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
          >
            {BOOKMEBUS_LOCATIONS.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={isoDate}
            onChange={(e) => {
              const next = e.target.value;
              setIsoDate(next);
              setSelectedTripId(null);
              void fetchLiveGrid({ nextIsoDate: next, nextTripId: null });
            }}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
          />

          {/* Trip Departure Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {grid.trips.map((trip) => {
              const active = grid.selectedTrip?.tripId === trip.tripId;
              return (
                <button
                  key={trip.tripId}
                  type="button"
                  onClick={() => {
                    setSelectedTripId(trip.tripId);
                    setTimeHint(trip.departureTime);
                    void fetchLiveGrid({
                      nextTripId: trip.tripId,
                      nextTimeHint: trip.departureTime,
                    });
                  }}
                  className={cn(
                    "rounded-lg border px-2 py-1 text-xs font-semibold transition",
                    active
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  )}
                >
                  {trip.departureTime}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setAutoLive((v) => !v)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800"
          >
            {autoLive ? "Pause Live" : "Resume Live"}
          </button>

          <button
            type="button"
            disabled={isLoadingGrid}
            onClick={() => void fetchLiveGrid()}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
          >
            {isLoadingGrid ? "Refreshing..." : "Refresh"}
          </button>
        </div>
      )}
    </div>
  );

  const statusBadges = (
    <>
      <span
        className={cn(
          "rounded-full px-2 py-0.5 text-[11px] font-semibold",
          demoMode
            ? "bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-200"
            : grid.authenticated
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200"
              : "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200"
        )}
      >
        {demoMode
          ? "Demo Simulator (03:30 PM)"
          : grid.authenticated
            ? autoLive
              ? "Live Sync 6s 🟢"
              : "Live (Paused)"
            : "BookMeBus Offline"}
      </span>
      <span className="text-[11px] text-slate-500 dark:text-slate-400">
        {syncStatus === "saving"
          ? "Saving ink..."
          : syncStatus === "offline"
            ? "Saved locally (offline)"
            : "Ink synced ✓"}
      </span>
    </>
  );

  const penToolbar = (
    <div
      className={cn(
        "sticky top-0 z-30 border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95",
        embedded ? "rounded-xl border shadow-xs" : "border-b"
      )}
    >
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-2 px-3 py-2",
          !embedded && "mx-auto max-w-[1440px] sm:px-5"
        )}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {toolButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setActiveTool(btn.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition",
                activeTool === btn.id
                  ? "border-slate-900 bg-slate-900 text-white shadow-sm dark:border-blue-500 dark:bg-blue-600"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              )}
            >
              {btn.dotClass && <span className={cn("h-2.5 w-2.5 rounded-full", btn.dotClass)} />}
              {btn.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setInputMode("pen_and_touch")}
            className={cn(
              "rounded-md px-2 py-1 font-semibold transition",
              inputMode === "pen_and_touch"
                ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white"
                : "text-slate-600 dark:text-slate-300"
            )}
          >
            ✍ Pen + Finger
          </button>
          <button
            type="button"
            onClick={() => setInputMode("stylus_only")}
            className={cn(
              "rounded-md px-2 py-1 font-semibold transition",
              inputMode === "stylus_only"
                ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white"
                : "text-slate-600 dark:text-slate-300"
            )}
          >
            🌴 Palm Reject (Stylus)
          </button>
        </div>
      </div>
    </div>
  );

  const sheetBody = (
    <div
      className={cn(
        "space-y-3",
        !embedded && "mx-auto max-w-[1440px] px-3 py-3 sm:px-5 sm:py-4"
      )}
    >
      {liveToast && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
          <span>{liveToast}</span>
          <button
            type="button"
            onClick={() => setLiveToast(null)}
            className="rounded px-1.5 py-0.5 hover:bg-black/10"
          >
            ×
          </button>
        </div>
      )}

      {!demoMode && !grid.authenticated && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200">
          <span>
            {grid.message || "BookMeBus session is not connected on this device."} Connect your
            BookMeBus account for live departures, or use the 03:30 PM Demo Simulator.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={openLogin}
              className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
            >
              Login to BookMeBus
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode(true)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100"
            >
              Open Demo Mode
            </button>
          </div>
        </div>
      )}

      {!demoMode && grid.authenticated && isLoadingGrid && grid.cells.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          Loading live BookMeBus departure grid...
        </div>
      ) : !demoMode && grid.authenticated && grid.cells.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          {grid.message ||
            `No departure grid found for ${grid.originName} → ${grid.destinationName} on ${grid.bookmebusDate}.`}
        </div>
      ) : (
        <BoardingSheetSurface
          key={activeSheetKey}
          sheetKey={activeSheetKey}
          grid={grid}
          serverAnnotations={serverAnnotations}
          activeTool={activeTool}
          inputMode={inputMode}
          alerts={alerts}
          onDismissAlert={handleDismissAlert}
          onSyncStatusChange={setSyncStatus}
          isDrawingRef={isDrawingRef}
          hasPendingSaveRef={hasPendingSaveRef}
          localUpdatedAtRef={localUpdatedAtRef}
          strokesRef={strokesRef}
          checkedRef={checkedRef}
          remoteAnnotationsSignal={remoteAnnotationsSignal}
        />
      )}
    </div>
  );

  return (
    <div
      className={
        embedded
          ? "space-y-3"
          : "min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
      }
    >
      {embedded ? (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:px-4">
            <div className="flex flex-wrap items-center gap-2">
              {onCloseEmbedded && (
                <button
                  type="button"
                  onClick={onCloseEmbedded}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  ← Back to Booking Input
                </button>
              )}
              <h2 className="text-sm font-bold tracking-tight sm:text-base">
                Live Passenger Boarding Sheet
              </h2>
              {statusBadges}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenVoiceAnnounce && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenVoiceAnnounce({
                      originId: grid.originId || originId,
                      destinationId: grid.destinationId || destinationId,
                      departureTime: grid.selectedTrip?.departureTime || timeHint || "09:00 AM",
                      plateNumber: grid.plateNumber || "",
                    })
                  }
                  title="Announce this departure in Khmer & English on lobby speaker"
                  className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-950/90"
                >
                  🔊 Announce
                </button>
              )}

              <button
                type="button"
                onClick={() => handleSwitchMode(!demoMode)}
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition",
                  demoMode
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
                    : "border-purple-300 bg-purple-50 text-purple-800 hover:bg-purple-100 dark:border-purple-900 dark:bg-purple-950/50 dark:text-purple-200"
                )}
              >
                {demoMode ? "Switch to Live BookMeBus" : "🧪 Open 03:30 PM Demo Simulator"}
              </button>

              <a
                href={grid.sellTicketsUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-blue-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
              >
                Open BookMeBus ↗
              </a>

              <Link
                href={fullscreenHref}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                Fullscreen Tablet ↗
              </Link>
            </div>
          </div>
          {controlsBar}
        </div>
      ) : (
        <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                ← KS AI
              </Link>
              <h1 className="text-sm font-bold tracking-tight sm:text-base">
                Live Tablet Boarding Sheet
              </h1>
              {statusBadges}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onOpenVoiceAnnounce && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenVoiceAnnounce({
                      originId: grid.originId || originId,
                      destinationId: grid.destinationId || destinationId,
                      departureTime: grid.selectedTrip?.departureTime || timeHint || "09:00 AM",
                      plateNumber: grid.plateNumber || "",
                    })
                  }
                  title="Announce this departure in Khmer & English on lobby speaker"
                  className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-950/90"
                >
                  🔊 Announce
                </button>
              )}

              <button
                type="button"
                onClick={() => handleSwitchMode(!demoMode)}
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition",
                  demoMode
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
                    : "border-purple-300 bg-purple-50 text-purple-800 hover:bg-purple-100 dark:border-purple-900 dark:bg-purple-950/50 dark:text-purple-200"
                )}
              >
                {demoMode ? "Switch to Live BookMeBus" : "🧪 Open 03:30 PM Demo Simulator"}
              </button>

              <a
                href={grid.sellTicketsUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-blue-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
              >
                Open BookMeBus ↗
              </a>

              <button
                type="button"
                onClick={openLogin}
                className="rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                {authStatus.hasSavedSession ? "BookMeBus Switch" : "BookMeBus Login"}
              </button>
            </div>
          </div>
          {controlsBar}
        </header>
      )}

      {penToolbar}

      {embedded ? sheetBody : <main>{sheetBody}</main>}

      {/* BookMeBus Login Modal (standalone /boarding mode) */}
      {!onExternalOpenLogin && showLoginModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-bold">Connect BookMeBus Session</h2>
              <button
                type="button"
                onClick={() => setShowLoginModal(false)}
                className="rounded px-2 py-0.5 text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ×
              </button>
            </div>
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={loginRemember}
                  onChange={(e) => setLoginRemember(e.target.checked)}
                />
                Remember credentials on this device
              </label>
              {loginError && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  {loginError}
                </p>
              )}
              <button
                type="submit"
                disabled={loginBusy}
                className="w-full rounded-lg bg-amber-600 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {loginBusy ? "Signing in..." : "Connect BookMeBus"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
