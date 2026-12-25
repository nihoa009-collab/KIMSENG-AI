"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BOOKMEBUS_BASE_URL,
  BOOKMEBUS_LOCATIONS,
  getBookMeBusLocationName,
} from "@/constants/bookmebus";
import { DriverPrintModal, print80mmReceiptHtml } from "@/components/driver-print-modal";
import type { BookMeBusPrintData } from "@/lib/driver-print";
import { cn } from "@/lib/utils";
import type {
  BoardingGridResponse,
  BoardingSeatData,
  BoardingSheetAnnotations,
  SeatCheckInStatus,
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

const LIVE_POLL_INTERVAL_MS = 3000;
const LOCAL_STORAGE_PREFIX = "ks_boarding_sheet_v1:";

function isValidSeatCheckStatus(value: unknown): value is SeatCheckInStatus {
  return (
    value === "present" ||
    value === "en_route" ||
    value === "went_early" ||
    value === "no_show"
  );
}

function normalizeSeatStatuses(
  rawStatuses?: Record<string, SeatCheckInStatus>,
  rawChecked?: Record<string, boolean>
): Record<string, SeatCheckInStatus> {
  const result: Record<string, SeatCheckInStatus> = {};
  if (rawStatuses && typeof rawStatuses === "object") {
    for (const [seatLabel, status] of Object.entries(rawStatuses)) {
      if (isValidSeatCheckStatus(status)) {
        result[seatLabel] = status;
      }
    }
    return result;
  }
  if (rawChecked && typeof rawChecked === "object") {
    for (const [seatLabel, checked] of Object.entries(rawChecked)) {
      if (checked === true) {
        result[seatLabel] = "present";
      }
    }
  }
  return result;
}

function getSeatCheckStatus(
  annotations: BoardingSheetAnnotations,
  seatLabel: string
): SeatCheckInStatus | null {
  const explicit = annotations.seatStatuses?.[seatLabel];
  if (isValidSeatCheckStatus(explicit)) {
    return explicit;
  }
  if (annotations.seatStatuses) {
    return null;
  }
  return annotations.checkedSeats[seatLabel] ? "present" : null;
}

function getSeatStatusSymbol(status: SeatCheckInStatus | null): string {
  if (status === "en_route") return "○";
  if (status === "went_early") return "<---";
  if (status === "no_show") return "✕";
  return "✓";
}

function getModernSeatNumberColorClass(checkStatus: SeatCheckInStatus | null): string {
  if (checkStatus === "present") return "bg-emerald-600 text-white";
  if (checkStatus === "en_route") return "bg-sky-500 text-white";
  if (checkStatus === "went_early") return "bg-amber-500 text-white";
  if (checkStatus === "no_show") return "bg-rose-600 text-white";
  return "bg-blue-600 text-white";
}

function getBmbSeatNumberColorClass(checkStatus: SeatCheckInStatus | null): string {
  if (checkStatus === "present") return "bg-[#16a34a] text-white";
  if (checkStatus === "en_route") return "bg-[#0284c7] text-white";
  if (checkStatus === "went_early") return "bg-[#d97706] text-white";
  if (checkStatus === "no_show") return "bg-[#e11d48] text-white";
  return "bg-[#337ab7] text-white";
}

const SEAT_STATUS_OPTIONS: Array<{
  value: SeatCheckInStatus;
  symbol: string;
  khmerLabel: string;
}> = [
  { value: "present", symbol: "✓", khmerLabel: "បេន" },
  { value: "en_route", symbol: "○", khmerLabel: "ឡើងតាមផ្លូវ" },
  { value: "went_early", symbol: "<---", khmerLabel: "ទៅមុន" },
  { value: "no_show", symbol: "✕", khmerLabel: "មិនឃើញ" },
];

function SeatStatusMenu({
  currentStatus,
  positionClass,
  onSelect,
}: {
  currentStatus: SeatCheckInStatus | null;
  positionClass: string;
  onSelect: (status: SeatCheckInStatus | null) => void;
}) {
  return (
    <div
      data-seat-status-menu="true"
      onClick={(e) => e.stopPropagation()}
      style={{
        fontFamily:
          '"Khmer OS Battambang", var(--font-battambang), "Battambang", "Noto Sans Khmer", sans-serif',
      }}
      className={cn(
        "absolute z-50 flex min-w-[170px] flex-col gap-0.5 rounded-xl border border-slate-200 bg-white p-1 text-left shadow-xl ring-1 ring-black/5",
        positionClass
      )}
    >
      {SEAT_STATUS_OPTIONS.map((opt) => {
        const isActive = currentStatus === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(opt.value);
            }}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-semibold transition",
              opt.value === "present"
                ? isActive
                  ? "bg-emerald-50 text-emerald-900"
                  : "text-slate-800 hover:bg-emerald-50"
                : opt.value === "en_route"
                  ? isActive
                    ? "bg-sky-50 text-sky-900"
                    : "text-slate-800 hover:bg-sky-50"
                  : opt.value === "went_early"
                    ? isActive
                      ? "bg-amber-50 text-amber-900"
                      : "text-slate-800 hover:bg-amber-50"
                    : isActive
                      ? "bg-rose-50 text-rose-900"
                      : "text-slate-800 hover:bg-rose-50"
            )}
          >
            <span
              className={cn(
                "inline-flex h-5 w-7 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-0.5 font-bold leading-none",
                opt.value === "went_early" ? "text-[10.5px] tracking-tighter" : "text-[12px]",
                opt.value === "present"
                  ? isActive
                    ? "bg-emerald-600 text-white"
                    : "bg-emerald-100 text-emerald-700"
                  : opt.value === "en_route"
                    ? isActive
                      ? "bg-sky-500 text-white"
                      : "bg-sky-100 text-sky-700"
                    : opt.value === "went_early"
                      ? isActive
                        ? "bg-amber-500 text-white"
                        : "bg-amber-100 text-amber-800"
                      : isActive
                        ? "bg-rose-600 text-white"
                        : "bg-rose-100 text-rose-700"
              )}
            >
              {opt.symbol}
            </span>
            <span className="whitespace-nowrap">{opt.khmerLabel}</span>
          </button>
        );
      })}
      {currentStatus !== null && (
        <>
          <div className="my-0.5 border-t border-slate-100" />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <span className="inline-flex h-5 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[12px] text-slate-600">
              ↺
            </span>
            <span className="whitespace-nowrap">ដកចេញ</span>
          </button>
        </>
      )}
    </div>
  );
}

interface KsKhmerSuggestHandle {
  element: HTMLElement;
  refresh: () => void;
  destroy: () => void;
}

declare global {
  interface Window {
    __ksKhmerSuggest?: {
      mountInlinePanel: (
        textarea: HTMLTextAreaElement,
        options?: { maxRows?: number; onValueChange?: () => void }
      ) => KsKhmerSuggestHandle;
    };
  }
}

const KHMER_BATTAMBANG_FONT_FAMILY =
  '"Khmer OS Battambang", var(--font-battambang), "Battambang", "Noto Sans Khmer", sans-serif';

const DOUBLE_TAP_WINDOW_MS = 450;
const DBLCLICK_PRINT_WINDOW_MS = 280;
const TAP_MOVE_CANCEL_PX = 18;

type AfterPayPrintAction = "print_original" | "print_custom" | null;

type SaveSeatDescriptionFn = (
  seat: BoardingSeatData,
  nextDescription: string
) => Promise<{ ok: boolean; lockedByBookMeBus?: boolean; message?: string }>;

type PayReservationFn = (
  seat: BoardingSeatData
) => Promise<{ ok: boolean; message?: string }>;

function extractSeatPrintTargetId(seat: BoardingSeatData): string {
  const urlMatch = seat.reservationUrl?.match(/\/reservations\/([A-Za-z0-9_-]{6,})(?:[/?#]|$)/i);
  if (urlMatch?.[1] && !/^(new|edit)$/i.test(urlMatch[1])) {
    return urlMatch[1];
  }
  return seat.reservationNumber.replace(/^R-/i, "").trim();
}

function getSeatOverrideKey(seat: BoardingSeatData): string {
  const normalizedNumber = seat.reservationNumber.replace(/^R-/i, "").trim();
  return normalizedNumber ? `res:${normalizedNumber}` : `seat:${seat.label}`;
}

function getEffectiveSeatDescription(
  seat: BoardingSeatData,
  annotations: BoardingSheetAnnotations
): string {
  const overrides = annotations.descriptionOverrides;
  if (overrides) {
    const normalizedNumber = seat.reservationNumber.replace(/^R-/i, "").trim();
    if (
      normalizedNumber &&
      Object.prototype.hasOwnProperty.call(overrides, `res:${normalizedNumber}`)
    ) {
      return overrides[`res:${normalizedNumber}`] ?? "";
    }
    if (Object.prototype.hasOwnProperty.call(overrides, `seat:${seat.label}`)) {
      return overrides[`seat:${seat.label}`] ?? "";
    }
  }
  return seat.description;
}

function computeClientSeatFingerprint(seat: BoardingSeatData, nextDescription: string): string {
  return [
    seat.status,
    seat.reservationNumber,
    seat.passengerName,
    seat.phone,
    nextDescription,
    seat.pickupAddress,
    seat.pickupNote,
    seat.reservationStatusText,
  ].join("|");
}

function SeatNumberBadge({
  label,
  className,
  onOpenDetail,
}: {
  label: string;
  className: string;
  onOpenDetail: (seatLabel: string) => void;
}) {
  return (
    <button
      type="button"
      data-seat-number-btn="true"
      title="Tap or click seat number for full passenger details"
      aria-label={`Seat ${label} — view full details`}
      onClick={(e) => {
        e.stopPropagation();
        onOpenDetail(label);
      }}
      className={cn(
        "cursor-pointer select-none touch-manipulation transition hover:brightness-110 active:scale-95",
        className
      )}
    >
      {label}
    </button>
  );
}

function EditableSeatDescription({
  seat,
  effectiveDescription,
  variant,
  isEditing,
  onStartEdit,
  onCancelEdit,
  onSave,
}: {
  seat: BoardingSeatData;
  effectiveDescription: string;
  variant: "modern_mobile" | "modern_desktop" | "bmb" | "table" | "modal";
  isEditing: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSave: SaveSeatDescriptionFn;
}) {
  const [draft, setDraft] = useState(effectiveDescription);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editorWrapRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const suggestHostRef = useRef<HTMLDivElement | null>(null);
  const lastTapRef = useRef<number>(0);
  const pointerStartRef = useRef<{ x: number; y: number; pointerType: string } | null>(null);
  const canEdit = seat.status !== "blank" && Boolean(seat.reservationNumber || seat.reservationUrl);

  useEffect(() => {
    if (!isEditing || variant !== "modal") return;
    const frame = window.requestAnimationFrame(() => {
      editorWrapRef.current?.scrollIntoView({ block: "nearest" });
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [isEditing, variant]);

  useEffect(() => {
    if (!isEditing || variant !== "modal") return;
    let handle: KsKhmerSuggestHandle | null = null;
    const tryMount = () => {
      if (handle) return;
      const ta = textareaRef.current;
      const host = suggestHostRef.current;
      const api = typeof window !== "undefined" ? window.__ksKhmerSuggest : undefined;
      if (!ta || !host || !api?.mountInlinePanel) return;
      host.innerHTML = "";
      handle = api.mountInlinePanel(ta, {
        maxRows: 3,
        onValueChange: () => {
          setDraft(ta.value);
        },
      });
      host.appendChild(handle.element);
      window.requestAnimationFrame(() => {
        handle?.refresh();
      });
    };
    tryMount();
    window.addEventListener("ks-khmer-suggest-ready", tryMount);
    return () => {
      window.removeEventListener("ks-khmer-suggest-ready", tryMount);
      if (handle) {
        handle.destroy();
        handle = null;
      }
    };
  }, [isEditing, variant]);

  const beginEdit = () => {
    if (variant === "modal") {
      setDraft(effectiveDescription);
      setError(null);
    }
    onStartEdit();
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    pointerStartRef.current = { x: e.clientX, y: e.clientY, pointerType: e.pointerType };
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!canEdit || e.pointerType === "mouse") return;
    const start = pointerStartRef.current;
    pointerStartRef.current = null;
    if (start) {
      if (
        Math.abs(e.clientX - start.x) > TAP_MOVE_CANCEL_PX ||
        Math.abs(e.clientY - start.y) > TAP_MOVE_CANCEL_PX
      ) {
        return;
      }
    }
    const now = Date.now();
    if (now - lastTapRef.current <= DOUBLE_TAP_WINDOW_MS) {
      lastTapRef.current = 0;
      e.preventDefault();
      e.stopPropagation();
      beginEdit();
    } else {
      lastTapRef.current = now;
    }
  };

  const handleSave = async () => {
    if (saving) return;
    const normalized = draft.replace(/\r\n/g, "\n").trim();
    setSaving(true);
    setError(null);
    const res = await onSave(seat, normalized);
    setSaving(false);
    if (res.ok) {
      onCancelEdit();
    } else {
      setError(res.message || "Failed to update description.");
    }
  };

  if (isEditing && variant === "modal") {
    return (
      <div
        ref={editorWrapRef}
        data-seat-desc-editor="true"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="relative z-20 rounded-xl border border-amber-400 bg-amber-50 p-2.5 shadow-sm"
      >
        <textarea
          ref={textareaRef}
          name="description"
          data-ks-desc-inline="true"
          value={draft}
          rows={4}
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onCancelEdit();
            } else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.stopPropagation();
              void handleSave();
            }
          }}
          placeholder="Type description..."
          style={{ fontFamily: KHMER_BATTAMBANG_FONT_FAMILY }}
          className="min-h-[96px] w-full resize-y rounded-lg border border-amber-300 bg-white px-3 py-2 text-[16px] leading-snug text-slate-950 focus:border-blue-500 focus:outline-none disabled:opacity-60"
        />
        <div ref={suggestHostRef} className="mt-2" />
        {error && (
          <div className="mt-2 rounded bg-rose-100 px-2 py-1 text-[12px] font-semibold text-rose-800">
            {error}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
          <span className="mr-auto text-[11px] text-slate-600">
            Enter save • Shift+Enter newline • Tab autocomplete • Esc cancel
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={(e) => {
              e.stopPropagation();
              onCancelEdit();
            }}
            className="rounded-md border border-slate-300 bg-white px-3 py-1 text-[12px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={(e) => {
              e.stopPropagation();
              void handleSave();
            }}
            className="rounded-md bg-blue-600 px-3.5 py-1 text-[12px] font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    );
  }

  const interactiveProps = canEdit
    ? {
        onMouseDown: (e: React.MouseEvent) => {
          if (e.detail >= 2) e.preventDefault();
        },
        onDoubleClick: (e: React.MouseEvent) => {
          e.stopPropagation();
          beginEdit();
        },
        onPointerDown: handlePointerDown,
        onPointerUp: handlePointerUp,
        title: "Double-click / double-tap to edit description",
      }
    : {};

  if (!effectiveDescription) {
    if (!canEdit) return null;
    if (variant === "modal") {
      return (
        <div
          {...interactiveProps}
          onClick={(e) => {
            e.stopPropagation();
            beginEdit();
          }}
          style={{ fontFamily: KHMER_BATTAMBANG_FONT_FAMILY }}
          className="cursor-pointer touch-manipulation rounded-lg border border-dashed border-amber-300 bg-amber-50/50 px-3 py-3 text-[15px] italic text-slate-500 transition hover:bg-amber-50"
        >
          No description yet — tap or click here to add one.
        </div>
      );
    }
    return (
      <div
        {...interactiveProps}
        onClick={(e) => {
          e.stopPropagation();
          beginEdit();
        }}
        className={cn(
          "cursor-pointer select-text touch-manipulation rounded border border-dashed border-transparent text-slate-400 transition hover:border-amber-300 hover:bg-amber-50/70 hover:text-slate-600",
          variant === "modern_mobile"
            ? "px-1 py-0.5 text-[9.5px]"
            : variant === "bmb"
              ? "py-0.5 text-[13px] italic"
              : "mt-1 px-2 py-0.5 text-[11.5px] italic"
        )}
      >
        {variant === "modern_mobile" ? "+ Note" : "+ Add description"}
      </div>
    );
  }

  if (variant === "bmb") {
    const multilineDesc =
      effectiveDescription.includes("\n") || effectiveDescription.length > 22;
    return (
      <div
        {...interactiveProps}
        className={cn(
          "whitespace-pre-wrap break-words rounded transition",
          canEdit && "cursor-pointer touch-manipulation hover:bg-[#fff9db]"
        )}
      >
        <span className="italic text-[#777777]">Description:</span>
        {multilineDesc ? (
          <div className="font-bold text-[#111111]">{effectiveDescription}</div>
        ) : (
          <>
            {" "}
            <span className="font-bold text-[#111111]">{effectiveDescription}</span>
          </>
        )}
      </div>
    );
  }

  if (variant === "modern_mobile") {
    return (
      <div
        {...interactiveProps}
        style={{ fontFamily: KHMER_BATTAMBANG_FONT_FAMILY }}
        className={cn(
          "whitespace-pre-wrap break-words rounded bg-amber-50 px-1 py-0.5 text-[10px] leading-snug text-slate-950 transition",
          canEdit && "cursor-pointer touch-manipulation active:bg-amber-100"
        )}
      >
        {effectiveDescription}
      </div>
    );
  }

  if (variant === "table") {
    return (
      <div
        {...interactiveProps}
        style={{ fontFamily: KHMER_BATTAMBANG_FONT_FAMILY }}
        className={cn(
          "whitespace-pre-wrap break-words rounded bg-amber-50 px-2 py-1 text-[14px] font-medium text-slate-900 transition",
          canEdit && "cursor-pointer touch-manipulation hover:ring-1 hover:ring-amber-300"
        )}
      >
        {effectiveDescription}
      </div>
    );
  }

  if (variant === "modal") {
    return (
      <div
        {...interactiveProps}
        style={{ fontFamily: KHMER_BATTAMBANG_FONT_FAMILY }}
        className={cn(
          "whitespace-pre-wrap break-words rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[16.5px] leading-relaxed text-slate-950 transition",
          canEdit && "cursor-pointer touch-manipulation hover:ring-1 hover:ring-amber-400"
        )}
      >
        {effectiveDescription}
      </div>
    );
  }

  return (
    <div
      {...interactiveProps}
      style={{ fontFamily: KHMER_BATTAMBANG_FONT_FAMILY }}
      className={cn(
        "mt-1 whitespace-pre-wrap break-words rounded bg-amber-50 px-2 py-1.5 text-[14px] font-normal leading-relaxed text-slate-950 transition",
        canEdit && "cursor-pointer touch-manipulation hover:ring-1 hover:ring-amber-300"
      )}
    >
      {effectiveDescription}
    </div>
  );
}

function PaySeatConfirmModal({
  seat,
  afterPayAction,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  seat: BoardingSeatData;
  afterPayAction: AfterPayPrintAction;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const fareText = seat.amount ? `$${seat.amount}` : seat.fare ? `$${seat.fare}` : "";
  const seatSummary = seat.relatedSeats ? `Seats ${seat.relatedSeats}` : `Seat ${seat.label}`;
  const isMultiSeat = Boolean(seat.relatedSeats && seat.relatedSeats.includes(","));
  const confirmLabel = busy
    ? "Paying..."
    : afterPayAction === "print_original"
      ? "💳 Pay & Print 80mm"
      : afterPayAction === "print_custom"
        ? "💳 Pay & Open Driver Print"
        : "💳 Confirm Pay";

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onCancel();
      } else if (e.key === "Enter" && !busy) {
        e.preventDefault();
        onConfirm();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel, onConfirm]);

  return (
    <div
      data-pay-confirm-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              Confirm Payment on BookMeBus
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              This will mark the reservation from <strong>ON_HOLD</strong> to <strong>PAID</strong>.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close payment confirmation"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-sm font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {afterPayAction && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
            BookMeBus requires confirming payment before printing an official 80mm receipt.
          </div>
        )}

        <div className="mt-3 space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Seat(s)</span>
            <span className="font-bold text-slate-900">{seatSummary}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Reservation</span>
            <span className="font-mono font-bold text-slate-900">
              #{seat.reservationBadgeCode || seat.reservationNumber.replace(/^R-/i, "") || "—"}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ticket / Fare</span>
            <span className="font-bold text-slate-900">
              {seat.ticketType || "—"}
              {fareText ? ` • ${fareText}` : ""}
            </span>
          </div>
          {(getDisplayCustomerName(seat.passengerName) || seat.phone) && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Passenger</span>
              <span className="truncate font-semibold text-slate-800">
                {[getDisplayCustomerName(seat.passengerName), seat.phone].filter(Boolean).join(" • ")}
              </span>
            </div>
          )}
        </div>

        {isMultiSeat && (
          <p className="mt-2.5 text-xs font-semibold text-amber-700">
            Note: All seats in this reservation ({seat.relatedSeats}) will be marked PAID together.
          </p>
        )}

        {error && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {error}
          </div>
        )}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-amber-600 disabled:opacity-60"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function SeatDetailModal({
  seat,
  effectiveDescription,
  grid,
  effectivePlate,
  effectiveDriver,
  checkStatus,
  onSelectStatus,
  isEditingDesc,
  onStartEditDesc,
  onCancelEditDesc,
  onSaveDescription,
  printingSeatLabel,
  onOpenPayConfirm,
  onPrintButtonClick,
  onClose,
}: {
  seat: BoardingSeatData;
  effectiveDescription: string;
  grid: BoardingGridResponse;
  effectivePlate: string;
  effectiveDriver: string;
  checkStatus: SeatCheckInStatus | null;
  onSelectStatus: (status: SeatCheckInStatus | null) => void;
  isEditingDesc: boolean;
  onStartEditDesc: () => void;
  onCancelEditDesc: () => void;
  onSaveDescription: SaveSeatDescriptionFn;
  printingSeatLabel: string | null;
  onOpenPayConfirm: (seat: BoardingSeatData, afterPayAction: AfterPayPrintAction) => void;
  onPrintButtonClick: (seat: BoardingSeatData) => void;
  onClose: () => void;
}) {
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const backdropPointerDownRef = useRef(false);
  const pickupText = [seat.pickupAddress, seat.pickupNote].filter(Boolean).join(" • ");
  const fareText = seat.amount ? `$${seat.amount}` : seat.fare ? `$${seat.fare}` : "";
  const canEdit = seat.status !== "blank" && Boolean(seat.reservationNumber || seat.reservationUrl);

  const handleCopyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedPhone(phone);
      window.setTimeout(() => setCopiedPhone((prev) => (prev === phone ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const descriptionSectionEl = (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-bold uppercase tracking-wide text-slate-500">
          Description (Synced to BookMeBus)
        </span>
        {canEdit && !isEditingDesc && (
          <button
            type="button"
            onClick={onStartEditDesc}
            className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[12px] font-bold text-amber-900 hover:bg-amber-100"
          >
            ✎ Edit
          </button>
        )}
      </div>
      <EditableSeatDescription
        key={`${seat.label}:${isEditingDesc ? "edit" : "view"}`}
        seat={seat}
        effectiveDescription={effectiveDescription}
        variant="modal"
        isEditing={isEditingDesc}
        onStartEdit={onStartEditDesc}
        onCancelEdit={onCancelEditDesc}
        onSave={onSaveDescription}
      />
    </div>
  );

  return (
    <div
      data-seat-detail-modal="true"
      onPointerDown={(e) => {
        backdropPointerDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && backdropPointerDownRef.current) {
          backdropPointerDownRef.current = false;
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-2 backdrop-blur-[1px] sm:items-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl"
      >
        {/* Modal Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3 sm:px-5 sm:py-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  "inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2.5 text-[16px] font-extrabold",
                  getModernSeatNumberColorClass(checkStatus)
                )}
              >
                Seat {seat.label}
              </span>
              {seat.status !== "blank" && seat.channelBadge && (
                <span
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[12.5px] font-bold text-white",
                    seat.channelBadge === "Agency"
                      ? "bg-indigo-600"
                      : seat.channelBadge === "Online"
                        ? "bg-teal-600"
                        : "bg-sky-500"
                  )}
                >
                  {seat.channelBadge}
                </span>
              )}
              {seat.status !== "blank" && seat.bmbLegBadge && (
                <span className="rounded-md bg-cyan-600 px-2 py-0.5 text-[12.5px] font-bold text-white">
                  {seat.bmbLegBadge}
                </span>
              )}
              {seat.status !== "blank" && (
                <span
                  className={cn(
                    "rounded-md px-2 py-0.5 text-[12.5px] font-extrabold uppercase tracking-wide",
                    seat.status === "paid"
                      ? "border border-emerald-300 bg-emerald-100 text-emerald-900"
                      : seat.status === "on_hold"
                        ? "border border-amber-300 bg-amber-100 text-amber-900"
                        : "bg-slate-200 text-slate-800"
                  )}
                >
                  {seat.reservationStatusText || seat.status}
                </span>
              )}
            </div>
            <div className="text-[12.5px] text-slate-500">
              {grid.originName} → {grid.destinationName} • {grid.bookmebusDate}{" "}
              {grid.selectedTrip?.departureTime ? `• ${grid.selectedTrip.departureTime}` : ""}
              {effectivePlate ? ` • ${effectivePlate}` : ""}
              {effectiveDriver ? ` • ${effectiveDriver}` : ""}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close seat details"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-lg font-bold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            ×
          </button>
        </div>

        {/* Modal Body */}
        <div className="space-y-4 p-4 sm:p-5">
          {seat.status === "blank" ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center">
              <div className="text-xl font-extrabold tracking-widest text-slate-400">BLANK</div>
              <div className="mt-1 text-sm text-slate-500">Available seat</div>
            </div>
          ) : (
            <>
              {/* Quick 3-Status Check-In Bar */}
              <div
                style={{ fontFamily: KHMER_BATTAMBANG_FONT_FAMILY }}
                className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2"
              >
                {SEAT_STATUS_OPTIONS.map((opt) => {
                  const isActive = checkStatus === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onSelectStatus(opt.value)}
                      className={cn(
                        "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[14px] font-bold transition",
                        opt.value === "present"
                          ? isActive
                            ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                            : "border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50"
                          : opt.value === "en_route"
                            ? isActive
                              ? "border-sky-500 bg-sky-500 text-white shadow-sm"
                              : "border-sky-200 bg-white text-sky-800 hover:bg-sky-50"
                            : opt.value === "went_early"
                              ? isActive
                                ? "border-amber-500 bg-amber-500 text-white shadow-sm"
                                : "border-amber-200 bg-white text-amber-800 hover:bg-amber-50"
                              : isActive
                                ? "border-rose-600 bg-rose-600 text-white shadow-sm"
                                : "border-rose-200 bg-white text-rose-800 hover:bg-rose-50"
                      )}
                    >
                      <span
                        className={cn(
                          opt.value === "went_early" && "text-[12px] tracking-tighter"
                        )}
                      >
                        {opt.symbol}
                      </span>
                      <span className="whitespace-nowrap">{opt.khmerLabel}</span>
                    </button>
                  );
                })}
                {checkStatus !== null && (
                  <button
                    type="button"
                    onClick={() => onSelectStatus(null)}
                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    ↺ ដកចេញ
                  </button>
                )}
              </div>

              {/* Description Editor brought to top while editing so textarea + Khmer chips are immediately visible */}
              {isEditingDesc && descriptionSectionEl}

              {/* Passenger & Reservation Info Grid */}
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-[15px] sm:grid-cols-2">
                <div>
                  <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">
                    Passenger
                  </div>
                  <div className="mt-0.5 text-[17px] font-bold text-slate-900">
                    {seat.passengerName || "Passenger"}
                  </div>
                  {(seat.gender || seat.nationality) && (
                    <div className="text-[13px] text-slate-500">
                      {[seat.gender, seat.nationality].filter(Boolean).join(" • ")}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">
                    Reservation ID
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[16px] font-bold text-slate-900">
                      {seat.reservationBadgeCode || seat.reservationNumber || "—"}
                    </span>
                    {seat.status === "on_hold" && (seat.reservationNumber || seat.reservationUrl) && (
                      <button
                        type="button"
                        onClick={() => onOpenPayConfirm(seat, null)}
                        title="Mark ON_HOLD reservation as PAID on BookMeBus"
                        className="hidden h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-md border border-amber-500 bg-amber-500 px-2.5 text-[12px] font-bold leading-none text-white hover:bg-amber-600 lg:inline-flex"
                      >
                        💳 Pay
                      </button>
                    )}
                    {seat.status === "paid" && (seat.reservationNumber || seat.reservationUrl) && (
                      <button
                        type="button"
                        disabled={printingSeatLabel === seat.label}
                        onClick={() => onPrintButtonClick(seat)}
                        title="Click: Print original 80mm receipt • Double-click: 80mm Driver Print box"
                        className="hidden h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-slate-50 px-2.5 text-[12px] font-bold leading-none text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 lg:inline-flex"
                      >
                        🖨 {printingSeatLabel === seat.label ? "..." : "Print"}
                      </button>
                    )}
                    {seat.reservationUrl && (
                      <a
                        href={seat.reservationUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[12px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        Open on BookMeBus ↗
                      </a>
                    )}
                  </div>
                  {(seat.relatedSeats || seat.referenceCode) && (
                    <div className="mt-0.5 text-[13px] text-slate-500">
                      {[
                        seat.relatedSeats ? `Seats: ${seat.relatedSeats}` : "",
                        seat.referenceCode ? `Ref: ${seat.referenceCode}` : "",
                      ]
                        .filter(Boolean)
                        .join(" • ")}
                    </div>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">
                    Phone Number(s)
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {[seat.phone, seat.secondaryPhone].filter(Boolean).length === 0 ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      [seat.phone, seat.secondaryPhone].filter(Boolean).map((ph) => (
                        <div
                          key={ph}
                          className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                        >
                          <span className="font-mono text-[16px] font-bold text-slate-900">
                            {ph}
                          </span>
                          <a
                            href={`tel:${ph.replace(/\s+/g, "")}`}
                            className="rounded bg-emerald-600 px-2 py-0.5 text-[12px] font-bold text-white hover:bg-emerald-700"
                          >
                            📞 Call
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleCopyPhone(ph)}
                            className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            {copiedPhone === ph ? "Copied ✓" : "Copy"}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {seat.email && (
                  <div className="sm:col-span-2">
                    <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">
                      Email
                    </div>
                    <div className="mt-0.5 break-all text-[15px] text-slate-800">{seat.email}</div>
                  </div>
                )}

                <div>
                  <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">
                    Ticket Type &amp; Fare
                  </div>
                  <div className="mt-0.5 text-[16px] font-bold text-slate-900">
                    {seat.ticketType || "—"}
                    {fareText ? ` • ${fareText}` : ""}
                  </div>
                </div>

                <div>
                  <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">
                    Direction
                  </div>
                  <div className="mt-0.5 text-[15px] font-semibold text-slate-800">
                    {seat.direction || `${grid.originName} - ${grid.destinationName}`}
                  </div>
                </div>

                {(seat.issuer || seat.createdAt) && (
                  <div className="sm:col-span-2">
                    <div className="text-[11.5px] font-semibold uppercase tracking-wide text-slate-400">
                      Issued By
                    </div>
                    <div className="mt-0.5 text-[14.5px] text-slate-700">
                      {[seat.issuer, seat.createdAt].filter(Boolean).join(" • ")}
                    </div>
                  </div>
                )}
              </div>

              {/* Pickup Box */}
              {(pickupText || seat.isRequestPickup) && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5">
                  <div className="text-[11.5px] font-bold uppercase tracking-wide text-sky-700">
                    📍 Pickup
                  </div>
                  <div className="mt-0.5 whitespace-pre-wrap break-words text-[15.5px] font-semibold leading-snug text-sky-950">
                    {pickupText || "Pickup requested"}
                  </div>
                </div>
              )}

              {/* Large Editable Description Box */}
              {!isEditingDesc && descriptionSectionEl}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function readLocalAnnotations(sheetKey: string): BoardingSheetAnnotations | null {
  if (!sheetKey || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${sheetKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BoardingSheetAnnotations>;
    if (!parsed || typeof parsed !== "object") return null;
    const seatStatuses = normalizeSeatStatuses(parsed.seatStatuses, parsed.checkedSeats);
    const checkedSeats: Record<string, boolean> = {};
    for (const [seatLabel, status] of Object.entries(seatStatuses)) {
      if (status === "present") checkedSeats[seatLabel] = true;
    }
    const descriptionOverrides: Record<string, string> = {};
    if (parsed.descriptionOverrides && typeof parsed.descriptionOverrides === "object") {
      for (const [k, v] of Object.entries(parsed.descriptionOverrides)) {
        if (/^(?:res|seat):[A-Za-z0-9_-]{1,32}$/.test(k) && typeof v === "string") {
          descriptionOverrides[k] = v;
        }
      }
    }
    return {
      sheetKey,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      checkedSeats,
      seatStatuses,
      ...(Object.keys(descriptionOverrides).length > 0 ? { descriptionOverrides } : {}),
      ...(typeof parsed.driverNote === "string" && parsed.driverNote ? { driverNote: parsed.driverNote } : {}),
      ...(typeof parsed.plateOverride === "string" && parsed.plateOverride
        ? { plateOverride: parsed.plateOverride }
        : {}),
      ...(typeof parsed.cashOrTripNote === "string" && parsed.cashOrTripNote
        ? { cashOrTripNote: parsed.cashOrTripNote }
        : {}),
    };
  } catch {
    return null;
  }
}

function pruneExpiredLocalAnnotations(): void {
  if (typeof window === "undefined") return;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Phnom_Penh",
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date());
    const year = parts.find((p) => p.type === "year")?.value ?? "2026";
    const month = parts.find((p) => p.type === "month")?.value ?? "01";
    const currentYearMonth = `${year}-${month}`;

    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(LOCAL_STORAGE_PREFIX)) continue;
      const m = k.match(/bmb:(\d{4}-\d{2})-/);
      if (m?.[1] && m[1] < currentYearMonth) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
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
    checkedSeats: {},
  };
}

type BoardingViewMode = "grid" | "bmb" | "table";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function compareSeatLabels(a: string, b: string): number {
  const numA = Number(a.replace(/\D+/g, ""));
  const numB = Number(b.replace(/\D+/g, ""));
  if (Number.isFinite(numA) && Number.isFinite(numB) && numA !== numB) {
    return numA - numB;
  }
  return a.localeCompare(b, undefined, { numeric: true });
}

function buildBoardingPrintHtml(params: {
  grid: BoardingGridResponse;
  annotations: BoardingSheetAnnotations;
  viewMode: BoardingViewMode;
}): string {
  const { grid, annotations, viewMode } = params;
  const allSeats = grid.cells.flat().filter((c): c is BoardingSeatData => c !== null);
  const bookedSeats = allSeats.filter((s) => s.status !== "blank");
  const paidCount = bookedSeats.filter((s) => s.status === "paid").length;
  const holdCount = bookedSeats.filter((s) => s.status === "on_hold").length;
  const presentCount = bookedSeats.filter(
    (s) => getSeatCheckStatus(annotations, s.label) === "present"
  ).length;
  const enRouteCount = bookedSeats.filter(
    (s) => getSeatCheckStatus(annotations, s.label) === "en_route"
  ).length;
  const wentEarlyCount = bookedSeats.filter(
    (s) => getSeatCheckStatus(annotations, s.label) === "went_early"
  ).length;
  const noShowCount = bookedSeats.filter(
    (s) => getSeatCheckStatus(annotations, s.label) === "no_show"
  ).length;
  const blankCount = allSeats.length - bookedSeats.length;

  const effectivePlate = annotations.plateOverride?.trim() || grid.plateNumber || "—";
  const effectiveDriver = annotations.driverNote?.trim() || grid.driverSummary || "—";
  const tripRemark = annotations.cashOrTripNote?.trim() || "";
  const printedAt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());

  const renderSeatMeta = (seat: BoardingSeatData) => {
    const phones = [seat.phone, seat.secondaryPhone].filter(Boolean).join(" / ");
    const pickupText = [seat.pickupAddress, seat.pickupNote].filter(Boolean).join(" • ");
    const issuedByText = [seat.issuer, seat.createdAt].filter(Boolean).join(" ");
    const fareText = seat.amount ? `$${seat.amount}` : seat.fare ? `$${seat.fare}` : "";
    const effectiveDesc = getEffectiveSeatDescription(seat, annotations);
    const checkStatus = getSeatCheckStatus(annotations, seat.label);
    const printCheckBox =
      checkStatus === "present"
        ? "[✓]"
        : checkStatus === "en_route"
          ? "[○]"
          : checkStatus === "went_early"
            ? "[<---]"
            : checkStatus === "no_show"
              ? "[✕]"
              : "[ ]";
    const showPickupBadge = seat.isRequestPickup || Boolean(pickupText);

    return {
      phones,
      pickupText,
      issuedByText,
      fareText,
      effectiveDesc,
      checkStatus,
      printCheckBox,
      showPickupBadge,
    };
  };

  let bodyMarkup = "";

  if (viewMode === "table") {
    const sortedSeats = [...allSeats].sort((a, b) => compareSeatLabels(a.label, b.label));
    const rowsHtml = sortedSeats
      .map((seat) => {
        if (seat.status === "blank") {
          return `
            <tr class="blank-row">
              <td class="c-seat"><span class="seat-num">${escapeHtml(seat.label)}</span></td>
              <td colspan="4" class="muted">Blank seat</td>
              <td class="c-status">—</td>
              <td class="c-check">[ ]</td>
            </tr>
          `;
        }
        const {
          phones,
          pickupText,
          issuedByText,
          fareText,
          effectiveDesc,
          checkStatus,
          printCheckBox,
          showPickupBadge,
        } = renderSeatMeta(seat);
        const rowCheckClass =
          checkStatus === "present"
            ? "checked-row"
            : checkStatus === "en_route"
              ? "en-route-row"
              : checkStatus === "went_early"
                ? "went-early-row"
                : checkStatus === "no_show"
                  ? "no-show-row"
                  : "";
        const seatNumStatusClass =
          checkStatus === "present"
            ? "st-present"
            : checkStatus === "en_route"
              ? "st-en-route"
              : checkStatus === "went_early"
                ? "st-went-early"
                : checkStatus === "no_show"
                  ? "st-no-show"
                  : "";
        const chanBadge = seat.bmbLegBadge
          ? `<span class="chan">${escapeHtml(seat.bmbLegBadge)}</span>`
          : "";
        const pickupBadge = showPickupBadge ? `<span class="chan">Pickup</span>` : "";

        return `
          <tr class="${rowCheckClass}">
            <td class="c-seat"><span class="seat-num ${seatNumStatusClass}">${escapeHtml(seat.label)}</span></td>
            <td class="c-res">
              <div class="badge-line">${chanBadge}${pickupBadge} <span class="bold">${escapeHtml(
                seat.reservationBadgeCode || "—"
              )}</span></div>
              ${seat.relatedSeats || seat.referenceCode ? `<div class="sub">${[seat.relatedSeats ? `Seats: ${escapeHtml(seat.relatedSeats)}` : "", seat.referenceCode ? `Ref: ${escapeHtml(seat.referenceCode)}` : ""].filter(Boolean).join(" • ")}</div>` : ""}
            </td>
            <td class="c-pax">
              <div class="bold">${escapeHtml(seat.passengerName || "—")}</div>
              ${phones ? `<div class="mono">${escapeHtml(phones)}</div>` : ""}
              ${seat.email ? `<div class="sub">${escapeHtml(seat.email)}</div>` : ""}
            </td>
            <td class="c-meta">
              ${seat.ticketType ? `<div><span class="lbl">Ticket type:</span> <span class="bold">${escapeHtml(seat.ticketType)}${fareText ? ` (${escapeHtml(fareText)})` : ""}</span></div>` : ""}
              ${issuedByText ? `<div class="sub"><span class="lbl">Issued by:</span> ${escapeHtml(issuedByText)}</div>` : ""}
            </td>
            <td class="c-note">
              ${pickupText ? `<div class="desc-line"><span class="lbl">Pickup:</span> ${escapeHtml(pickupText)}</div>` : ""}
              ${effectiveDesc ? `<div class="desc-line"><span class="lbl">Description:</span> <span class="bold">${escapeHtml(effectiveDesc)}</span></div>` : ""}
            </td>
            <td class="c-status">
              <span class="status-pill ${seat.status === "on_hold" ? "hold" : ""}">${escapeHtml(
                seat.reservationStatusText || seat.status
              )}</span>
            </td>
            <td class="c-check">${printCheckBox}</td>
          </tr>
        `;
      })
      .join("");

    bodyMarkup = `
      <table class="manifest-table">
        <thead>
          <tr>
            <th style="width:36px;">Seat</th>
            <th style="width:135px;">Reservation</th>
            <th style="width:135px;">Passenger / Phone</th>
            <th style="width:135px;">Type / Issued by</th>
            <th>Pickup &amp; Description</th>
            <th style="width:55px;">Status</th>
            <th style="width:40px;">Board</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;
  } else {
    const cellsHtml = grid.cells
      .map((row) =>
        row
          .map((seat) => {
            if (!seat) {
              return `<div class="grid-empty"></div>`;
            }
            if (seat.status === "blank") {
              return `
                <div class="seat-card blank">
                  <div class="seat-top">
                    <span class="seat-num">${escapeHtml(seat.label)}</span>
                    <span class="check-box">[ ]</span>
                  </div>
                </div>
              `;
            }

            const {
              phones,
              pickupText,
              issuedByText,
              fareText,
              effectiveDesc,
              checkStatus,
              printCheckBox,
              showPickupBadge,
            } = renderSeatMeta(seat);
            const cardCheckClass =
              checkStatus === "present"
                ? "checked"
                : checkStatus === "en_route"
                  ? "en-route"
                  : checkStatus === "went_early"
                    ? "went-early"
                    : checkStatus === "no_show"
                      ? "no-show"
                      : "";
            const seatNumStatusClass =
              checkStatus === "present"
                ? "st-present"
                : checkStatus === "en_route"
                  ? "st-en-route"
                  : checkStatus === "went_early"
                    ? "st-went-early"
                    : checkStatus === "no_show"
                      ? "st-no-show"
                      : "";
            return `
              <div class="seat-card ${cardCheckClass}">
                <div class="seat-top">
                  <div class="seat-id">
                    <span class="seat-num ${seatNumStatusClass}">${escapeHtml(seat.label)}</span>
                    ${seat.bmbLegBadge ? `<span class="chan">${escapeHtml(seat.bmbLegBadge)}</span>` : ""}
                    ${showPickupBadge ? `<span class="chan">Pickup</span>` : ""}
                  </div>
                  <div class="seat-right">
                    ${seat.reservationBadgeCode ? `<span class="res-code">${escapeHtml(seat.reservationBadgeCode)}</span>` : ""}
                    <span class="check-box">${printCheckBox}</span>
                  </div>
                </div>
                <div class="line-val">👤 ${escapeHtml(seat.passengerName)}</div>
                ${phones ? `<div class="line-val">📞 ${escapeHtml(phones)}</div>` : ""}
                ${seat.referenceCode || seat.relatedSeats ? `<div class="sub">${[seat.relatedSeats ? `Seats: ${seat.relatedSeats}` : "", seat.referenceCode ? `Ref: ${seat.referenceCode}` : ""].filter(Boolean).map(escapeHtml).join(" • ")}</div>` : ""}
                ${seat.email ? `<div class="sub">${escapeHtml(seat.email)}</div>` : ""}
                ${issuedByText ? `<div class="line-val"><span class="lbl">Issued by:</span> ${escapeHtml(issuedByText)}</div>` : ""}
                ${seat.ticketType ? `<div class="line-val"><span class="lbl">Ticket type:</span> <span class="bold">${escapeHtml(seat.ticketType)}${fareText ? ` (${escapeHtml(fareText)})` : ""}</span></div>` : ""}
                ${pickupText ? `<div class="desc-line"><span class="lbl">Pickup:</span> ${escapeHtml(pickupText)}</div>` : ""}
                ${effectiveDesc ? `<div class="desc-line"><span class="lbl">Description:</span> <span class="bold">${escapeHtml(effectiveDesc)}</span></div>` : ""}
                <div class="line-val"><span class="lbl">Direction:</span> ${escapeHtml(seat.direction || `${grid.originName} - ${grid.destinationName}`)}</div>
                <div class="line-val"><span class="lbl">Status:</span> <span class="status-pill ${seat.status === "on_hold" ? "hold" : ""}">${escapeHtml(
                  seat.reservationStatusText || seat.status
                )}</span></div>
              </div>
            `;
          })
          .join("")
      )
      .join("");

    bodyMarkup = `<div class="seat-grid">${cellsHtml}</div>`;
  }

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Departure List - ${escapeHtml(grid.originName)} to ${escapeHtml(grid.destinationName)} (${escapeHtml(
    grid.selectedTrip?.departureTime || ""
  )})</title>
  <style>
    @page { size: A4 portrait; margin: 6mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #333333;
      font-family: 'Khmer', 'Noto Sans Khmer', 'Khmer OS Battambang', 'Helvetica Neue', Arial, sans-serif;
      font-size: 9.5px;
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .bmb-head { text-align: center; margin-bottom: 6px; position: relative; }
    .bmb-route { font-size: 14px; font-weight: 500; color: #333; margin-bottom: 3px; }
    .bmb-meta { font-size: 10px; color: #333; margin: 2px 0; }
    .bmb-meta strong { font-weight: 700; }
    .printed-at { position: absolute; right: 0; top: 0; font-size: 8px; color: #777; }
    .tally-line { font-size: 8.5px; color: #555; margin-top: 3px; }
    .sub-bar {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      margin-bottom: 3px;
    }
    .station-row { font-size: 10px; color: #333; margin-bottom: 3px; }
    .station-row strong { font-size: 12px; font-weight: 700; }
    .veh-badge {
      display: inline-block;
      background: #337ab7;
      color: #fff;
      font-size: 9.5px;
      font-weight: 600;
      padding: 3px 8px;
      text-transform: uppercase;
    }
    .time-big { font-size: 15px; font-weight: 700; color: #333; }
    .seat-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      border-top: 1px solid #cccccc;
      border-left: 1px solid #cccccc;
    }
    .grid-empty {
      border-right: 1px solid #cccccc;
      border-bottom: 1px solid #cccccc;
      background: #f5f5f5;
      min-height: 82px;
    }
    .seat-card {
      border-right: 1px solid #cccccc;
      border-bottom: 1px solid #cccccc;
      background: #ffffff;
      padding: 4px 5px;
      display: flex;
      flex-direction: column;
      gap: 1.5px;
      min-height: 92px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .seat-card.checked { background: #f0fdf4; }
    .seat-card.en-route { background: #f0f9ff; }
    .seat-card.went-early { background: #fffbeb; }
    .seat-card.no-show { background: #fff1f2; }
    .seat-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #eeeeee;
      padding-bottom: 2px;
      margin-bottom: 2px;
      gap: 3px;
    }
    .seat-id { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; }
    .seat-right { display: flex; align-items: center; gap: 3px; }
    .seat-num {
      display: inline-block;
      background: #337ab7;
      color: #fff;
      font-weight: 700;
      font-size: 9px;
      padding: 1px 4px;
      border-radius: 2px;
      line-height: 1.1;
    }
    .seat-num.st-present { background: #16a34a; }
    .seat-num.st-en-route { background: #0284c7; }
    .seat-num.st-went-early { background: #d97706; }
    .seat-num.st-no-show { background: #e11d48; }
    .chan {
      display: inline-block;
      background: #5bc0de;
      color: #fff;
      font-size: 8px;
      font-weight: 600;
      padding: 1px 4px;
      border-radius: 2px;
      line-height: 1.1;
    }
    .res-code { font-weight: 700; font-size: 9px; color: #333; }
    .check-box { font-family: monospace; font-weight: 700; font-size: 9px; color: #555; }
    .line-val { font-size: 8.8px; color: #333; word-break: break-word; }
    .lbl { font-style: italic; color: #666; }
    .desc-line { font-size: 8.8px; color: #333; white-space: pre-wrap; word-break: break-word; }
    .bold { font-weight: 700; }
    .mono { font-family: monospace; font-weight: 600; }
    .sub { font-size: 8.2px; color: #555; word-break: break-word; }
    .badge-line { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; }
    .status-pill { font-weight: 700; }
    .status-pill.hold { background: #fef3c7; color: #92400e; padding: 0 3px; border-radius: 2px; }
    .manifest-table { width: 100%; border-collapse: collapse; font-size: 9px; }
    .manifest-table th, .manifest-table td {
      border: 1px solid #cccccc;
      padding: 3px 4px;
      vertical-align: top;
      text-align: left;
    }
    .manifest-table th { background: #f5f5f5; font-weight: 700; font-size: 8.8px; color: #333; }
    .manifest-table tr { page-break-inside: avoid; break-inside: avoid; }
    .checked-row td { background: #f0fdf4; }
    .en-route-row td { background: #f0f9ff; }
    .went-early-row td { background: #fffbeb; }
    .no-show-row td { background: #fff1f2; }
    .blank-row td { background: #f9f9f9; color: #777; }
    .c-seat, .c-status, .c-check { text-align: center !important; }
    .c-check { font-family: monospace; font-weight: 700; }
    .muted { color: #777; font-style: italic; }
  </style>
</head>
<body>
  <div class="bmb-head">
    <div class="printed-at">${escapeHtml(grid.bookmebusDate)} • Printed: ${escapeHtml(printedAt)}</div>
    <div class="bmb-route">${escapeHtml(grid.originName)} - ${escapeHtml(grid.destinationName)}</div>
    <div class="bmb-meta">Plate Number: <strong>${escapeHtml(effectivePlate)}</strong></div>
    <div class="bmb-meta">Driver: <strong>${escapeHtml(effectiveDriver)}</strong></div>
    ${tripRemark ? `<div class="bmb-meta">Remark: <strong>${escapeHtml(tripRemark)}</strong></div>` : ""}
    <div class="tally-line">Booked: ${bookedSeats.length}/${allSeats.length} • Paid: ${paidCount}${
      holdCount > 0 ? ` • Hold: ${holdCount}` : ""
    } • ✓ បេន: ${presentCount}/${bookedSeats.length}${
      enRouteCount > 0 ? ` • ○ ឡើងតាមផ្លូវ: ${enRouteCount}` : ""
    }${wentEarlyCount > 0 ? ` • &lt;--- ទៅមុន: ${wentEarlyCount}` : ""}${
      noShowCount > 0 ? ` • ✕ មិនឃើញ: ${noShowCount}` : ""
    } • Blank: ${blankCount}</div>
  </div>
  <div class="sub-bar">
    <div>
      <div class="station-row">Bus station: <strong>${escapeHtml(grid.originName)}</strong></div>
      <div class="veh-badge">${escapeHtml(grid.vehicleType || "VIP VAN")}</div>
    </div>
    <div class="time-big">${escapeHtml(grid.selectedTrip?.departureTime || "—")}</div>
  </div>
  ${bodyMarkup}
</body>
</html>`;
}

function printHtmlViaHiddenFrame(html: string): void {
  const frame = document.createElement("iframe");
  frame.style.position = "fixed";
  frame.style.right = "0";
  frame.style.bottom = "0";
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.border = "0";
  frame.setAttribute("aria-hidden", "true");
  document.body.appendChild(frame);

  const doc = frame.contentDocument ?? frame.contentWindow?.document;
  if (!doc || !frame.contentWindow) {
    frame.remove();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } finally {
      window.setTimeout(() => frame.remove(), 1500);
    }
  };

  window.setTimeout(triggerPrint, 180);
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
  prevAlerts: Record<string, SeatDiffAlert>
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
          detail: `Was: ${prevWho}`,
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
    toastParts.push(`New booking on Seat ${newSeats.join(", ")}`);
  }
  if (changedSeats.length > 0) {
    toastParts.push(`Seat ${changedSeats.join(", ")} changed/cancelled`);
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
    driverSummary: "",
    checkInState: "",
    rows: 0,
    cols: 4,
    cells: [],
    sellTicketsUrl: `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?${params.toString()}`,
    departureListUrl: `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?${params.toString()}`,
    fetchedAt: "",
  };
}

function BmbUserIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className="h-[18px] w-[18px] shrink-0 text-[#333333]"
    >
      <path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-5 6a5 5 0 0 1 10 0H3Z" />
    </svg>
  );
}

function BmbPhoneIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className="h-4 w-4 shrink-0 text-[#333333]"
    >
      <path d="M3.654 1.328a.678.678 0 0 0-1.015-.063L1.605 2.3c-.483.484-.661 1.169-.45 1.77a17.568 17.568 0 0 0 4.168 6.608 17.569 17.569 0 0 0 6.608 4.168c.601.211 1.286.033 1.77-.45l1.034-1.034a.678.678 0 0 0-.063-1.015l-2.307-1.794a.678.678 0 0 0-.58-.122l-2.19.547a1.745 1.745 0 0 1-1.657-.459L5.482 8.062a1.745 1.745 0 0 1-.46-1.657l.548-2.19a.678.678 0 0 0-.122-.58L3.654 1.328Z" />
    </svg>
  );
}

function BmbGridIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="h-[18px] w-[18px]">
      <path d="M1.5 2A.5.5 0 0 1 2 1.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5V2Zm8 0A.5.5 0 0 1 10 1.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-.5.5h-4a.5.5 0 0 1-.5-.5V2Zm-8 8A.5.5 0 0 1 2 9.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-.5.5H2a.5.5 0 0 1-.5-.5v-4Zm8 0a.5.5 0 0 1 .5-.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-.5.5h-4a.5.5 0 0 1-.5-.5v-4Z" />
    </svg>
  );
}

function BmbListIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="h-[18px] w-[18px]">
      <path
        fillRule="evenodd"
        d="M2 3.5a.75.75 0 1 1 1.5 0 .75.75 0 0 1-1.5 0Zm3 0A.5.5 0 0 1 5.5 3h9a.5.5 0 0 1 0 1h-9a.5.5 0 0 1-.5-.5ZM2 8a.75.75 0 1 1 1.5 0A.75.75 0 0 1 2 8Zm3 0a.5.5 0 0 1 .5-.5h9a.5.5 0 0 1 0 1h-9A.5.5 0 0 1 5 8Zm-3 4.5a.75.75 0 1 1 1.5 0 .75.75 0 0 1-1.5 0Zm3 0a.5.5 0 0 1 .5-.5h9a.5.5 0 0 1 0 1h-9a.5.5 0 0 1-.5-.5Z"
      />
    </svg>
  );
}

function SteeringWheelIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      aria-hidden="true"
      className="h-9 w-9 shrink-0"
    >
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.2" />
      <path strokeLinecap="round" d="M12 3v6.8M4.2 15.5l5.8-2.8M19.8 15.5l-5.8-2.8" />
    </svg>
  );
}

function WalkingCorridorIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      aria-hidden="true"
      className="h-8 w-8 shrink-0"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m0 0-3-3m3 3 3-3M12 4l-3 3m3-3 3 3" />
    </svg>
  );
}

const COL_SPAN_CLASS: Record<number, string> = {
  1: "col-span-1",
  2: "col-span-2",
  3: "col-span-3",
  4: "col-span-4",
};

const ROW_SPAN_CLASS: Record<number, string> = {
  1: "row-span-1",
  2: "row-span-2",
  3: "row-span-3",
  4: "row-span-4",
  5: "row-span-5",
  6: "row-span-6",
  7: "row-span-7",
  8: "row-span-8",
};

// ---- Compact phone-view helpers (Modern Grid, below lg breakpoint) ----

function getDisplayCustomerName(passengerName: string): string {
  const trimmed = passengerName.trim();
  if (!trimmed || /^passenger$/i.test(trimmed)) return "";
  return trimmed;
}

function shortenPhone(phone: string): string {
  const digits = phone.replace(/[\s-]/g, "");
  if (/^\+?855/.test(digits)) {
    return `0${digits.replace(/^\+?855/, "")}`;
  }
  return digits;
}

function compactTicketType(ticketType: string): string {
  const raw = ticketType.trim();
  const lower = raw.toLowerCase();
  if (lower === "agency_retail") return "Retail";
  if (lower === "online_booking") return "Online";
  const paren = raw.match(/^agency\s*\((.+)\)$/i);
  if (paren) return paren[1].trim();
  return raw.replace(/_/g, " ");
}

function compactFare(fareText: string): string {
  if (!fareText) return "";
  const n = Number(fareText.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? `$${n}` : fareText;
}

function compactIssuer(issuer: string): string {
  return issuer.replace(/_kimseng(_agency)?$/i, "");
}

type ModernEmptySlot =
  | { kind: "driver"; colSpan: number; rowSpan: 1 }
  | { kind: "aisle"; colSpan: number; rowSpan: number; isDoorway?: boolean }
  | { kind: "skip"; colSpan: 1; rowSpan: 1 };

function computeModernEmptySlotMap(
  cells: Array<Array<BoardingSeatData | null>>
): Map<string, ModernEmptySlot> {
  const slots = new Map<string, ModernEmptySlot>();
  if (cells.length === 0) return slots;

  // Merge adjacent non-seat cells in row 0 starting at (0,0) into one Driver Cabin zone
  const firstRow = cells[0] ?? [];
  if (firstRow.length > 0 && !firstRow[0]) {
    let colSpan = 1;
    while (colSpan < firstRow.length && !firstRow[colSpan] && colSpan < 4) {
      colSpan++;
    }
    slots.set("0:0", { kind: "driver", colSpan, rowSpan: 1 });
    for (let c = 1; c < colSpan; c++) {
      slots.set(`0:${c}`, { kind: "skip", colSpan: 1, rowSpan: 1 });
    }
  }

  for (let r = 0; r < cells.length; r++) {
    const row = cells[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      if (row[c] || slots.has(`${r}:${c}`)) continue;

      // Prefer vertical corridor merging so multi-row aisles link into one seamless path
      let rowSpan = 1;
      while (
        r + rowSpan < cells.length &&
        !cells[r + rowSpan]?.[c] &&
        !slots.has(`${r + rowSpan}:${c}`) &&
        rowSpan < 8
      ) {
        rowSpan++;
      }

      if (rowSpan > 1) {
        slots.set(`${r}:${c}`, { kind: "aisle", colSpan: 1, rowSpan });
        for (let dr = 1; dr < rowSpan; dr++) {
          slots.set(`${r + dr}:${c}`, { kind: "skip", colSpan: 1, rowSpan: 1 });
        }
        continue;
      }

      // Otherwise merge horizontal adjacent aisle spaces
      let colSpan = 1;
      while (
        c + colSpan < row.length &&
        !row[c + colSpan] &&
        !slots.has(`${r}:${c + colSpan}`) &&
        colSpan < 4
      ) {
        colSpan++;
      }
      const isDoorway = c + colSpan === row.length && r > 0 && r < cells.length - 1;
      slots.set(`${r}:${c}`, { kind: "aisle", colSpan, rowSpan: 1, isDoorway });
      for (let dc = 1; dc < colSpan; dc++) {
        slots.set(`${r}:${c + dc}`, { kind: "skip", colSpan: 1, rowSpan: 1 });
      }
    }
  }

  return slots;
}

interface BoardingSheetSurfaceProps {
  sheetKey: string;
  grid: BoardingGridResponse;
  viewMode: BoardingViewMode;
  onViewModeChange: (mode: BoardingViewMode) => void;
  serverAnnotations: BoardingSheetAnnotations | null;
  alerts: Record<string, SeatDiffAlert>;
  onDismissAlert: (seatLabel: string) => void;
  hasPendingSaveRef: React.MutableRefObject<boolean>;
  localUpdatedAtRef: React.MutableRefObject<string>;
  annotationsRef: React.MutableRefObject<BoardingSheetAnnotations>;
  remoteAnnotationsSignal: BoardingSheetAnnotations | null;
  onSaveReservationDescription: SaveSeatDescriptionFn;
  onPayReservation: PayReservationFn;
  onNotifyToast?: (msg: string) => void;
}

function BoardingSheetSurface({
  sheetKey,
  grid,
  viewMode,
  onViewModeChange,
  serverAnnotations,
  alerts,
  onDismissAlert,
  hasPendingSaveRef,
  localUpdatedAtRef,
  annotationsRef,
  remoteAnnotationsSignal,
  onSaveReservationDescription,
  onPayReservation,
  onNotifyToast,
}: BoardingSheetSurfaceProps) {
  const [annotations, setAnnotations] = useState<BoardingSheetAnnotations>(() => {
    const local = readLocalAnnotations(sheetKey);
    return mergeAnnotationsByRecency(sheetKey, serverAnnotations, local);
  });
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    localUpdatedAtRef.current = annotations.updatedAt;
    annotationsRef.current = annotations;
  }, [annotations, annotationsRef, localUpdatedAtRef]);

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

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }

      saveTimerRef.current = window.setTimeout(async () => {
        try {
          await fetch("/api/bookmebus/boarding/notes", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(next),
          });
        } catch {
          // keep local copy if offline
        } finally {
          hasPendingSaveRef.current = false;
        }
      }, 550);
    },
    [hasPendingSaveRef]
  );

  // Merge newer remote check-ins (e.g., gate <-> counter sync)
  useEffect(() => {
    if (!remoteAnnotationsSignal || remoteAnnotationsSignal.sheetKey !== sheetKey) return;
    if (hasPendingSaveRef.current) return;
    if (!remoteAnnotationsSignal.updatedAt) return;
    if (remoteAnnotationsSignal.updatedAt <= localUpdatedAtRef.current) return;

    const timer = window.setTimeout(() => {
      setAnnotations((prev) => {
        if (remoteAnnotationsSignal.updatedAt <= prev.updatedAt) return prev;
        writeLocalAnnotations(remoteAnnotationsSignal);
        return remoteAnnotationsSignal;
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hasPendingSaveRef, localUpdatedAtRef, remoteAnnotationsSignal, sheetKey]);

  const [openMenuSeat, setOpenMenuSeat] = useState<string | null>(null);
  const [editingDescSeat, setEditingDescSeat] = useState<string | null>(null);
  const [detailSeatLabel, setDetailSeatLabel] = useState<string | null>(null);
  const [printingSeatLabel, setPrintingSeatLabel] = useState<string | null>(null);
  const [driverPrintTarget, setDriverPrintTarget] = useState<{
    targetId: string;
    label: string;
  } | null>(null);
  const [payConfirmState, setPayConfirmState] = useState<{
    seat: BoardingSeatData;
    afterPayAction: AfterPayPrintAction;
    busy: boolean;
    error: string | null;
  } | null>(null);
  const printClickTimerRef = useRef<{ timerId: number; seatLabel: string } | null>(null);

  useEffect(() => {
    return () => {
      if (printClickTimerRef.current) {
        window.clearTimeout(printClickTimerRef.current.timerId);
        printClickTimerRef.current = null;
      }
    };
  }, []);

  const openPayConfirm = useCallback(
    (seat: BoardingSeatData, afterPayAction: AfterPayPrintAction = null) => {
      setOpenMenuSeat(null);
      setPayConfirmState({ seat, afterPayAction, busy: false, error: null });
    },
    []
  );

  const runDirectOriginal80mmPrint = useCallback(
    async (seat: BoardingSeatData) => {
      const targetId = extractSeatPrintTargetId(seat);
      if (!targetId) {
        onNotifyToast?.("Missing reservation ID for printing.");
        return;
      }
      setPrintingSeatLabel(seat.label);
      try {
        const res = await fetch(
          `/api/bookmebus/reservations/${encodeURIComponent(targetId)}/print`,
          { cache: "no-store" }
        );
        const json = (await res.json()) as {
          ok?: boolean;
          requiresPayment?: boolean;
          data?: BookMeBusPrintData;
          message?: string;
        };
        if (json.requiresPayment) {
          openPayConfirm(seat, "print_original");
          return;
        }
        if (!res.ok || !json.ok || !json.data?.receiptMainHtml) {
          onNotifyToast?.(json.message || "Failed to load 80mm receipt from BookMeBus.");
          return;
        }
        print80mmReceiptHtml(
          json.data.receiptMainHtml,
          `${json.data.reservationNo} — 80mm Receipt`
        );
      } catch (err) {
        onNotifyToast?.(
          err instanceof Error ? err.message : "Network error loading 80mm receipt."
        );
      } finally {
        setPrintingSeatLabel((prev) => (prev === seat.label ? null : prev));
      }
    },
    [onNotifyToast, openPayConfirm]
  );

  const openDriverPrintModalForSeat = useCallback((seat: BoardingSeatData) => {
    const targetId = extractSeatPrintTargetId(seat);
    if (!targetId) {
      onNotifyToast?.("Missing reservation ID for Driver Print.");
      return;
    }
    setDriverPrintTarget({
      targetId,
      label: seat.reservationBadgeCode || seat.reservationNumber || `Seat ${seat.label}`,
    });
  }, [onNotifyToast]);

  const handlePrintButtonClick = useCallback(
    (seat: BoardingSeatData) => {
      const pending = printClickTimerRef.current;
      if (pending && pending.seatLabel === seat.label) {
        window.clearTimeout(pending.timerId);
        printClickTimerRef.current = null;
        if (seat.status === "on_hold") {
          openPayConfirm(seat, "print_custom");
        } else {
          openDriverPrintModalForSeat(seat);
        }
        return;
      }

      if (pending) {
        window.clearTimeout(pending.timerId);
        printClickTimerRef.current = null;
      }

      const timerId = window.setTimeout(() => {
        printClickTimerRef.current = null;
        if (seat.status === "on_hold") {
          openPayConfirm(seat, "print_original");
        } else {
          void runDirectOriginal80mmPrint(seat);
        }
      }, DBLCLICK_PRINT_WINDOW_MS);

      printClickTimerRef.current = { timerId, seatLabel: seat.label };
    },
    [openDriverPrintModalForSeat, openPayConfirm, runDirectOriginal80mmPrint]
  );

  const handleConfirmPaySeat = useCallback(async () => {
    if (!payConfirmState || payConfirmState.busy) return;
    const { seat, afterPayAction } = payConfirmState;
    setPayConfirmState((prev) => (prev ? { ...prev, busy: true, error: null } : null));
    const res = await onPayReservation(seat);
    if (!res.ok) {
      setPayConfirmState((prev) =>
        prev ? { ...prev, busy: false, error: res.message || "Payment failed." } : null
      );
      return;
    }
    setPayConfirmState(null);
    if (afterPayAction === "print_original") {
      void runDirectOriginal80mmPrint({ ...seat, status: "paid", reservationStatusText: "PAID" });
    } else if (afterPayAction === "print_custom") {
      openDriverPrintModalForSeat({ ...seat, status: "paid", reservationStatusText: "PAID" });
    }
  }, [onPayReservation, openDriverPrintModalForSeat, payConfirmState, runDirectOriginal80mmPrint]);

  const openSeatDetailModal = useCallback(
    (seatLabel: string, startEditingDescription = false) => {
      setOpenMenuSeat(null);
      setDetailSeatLabel(seatLabel);
      setEditingDescSeat(startEditingDescription ? `modal:${seatLabel}` : null);
    },
    []
  );

  useEffect(() => {
    if (!openMenuSeat) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-seat-status-menu], [data-seat-status-trigger]")) return;
      setOpenMenuSeat(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMenuSeat(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuSeat]);

  useEffect(() => {
    if (!detailSeatLabel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (editingDescSeat) {
        setEditingDescSeat(null);
      } else {
        setDetailSeatLabel(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [detailSeatLabel, editingDescSeat]);

  const handleSelectSeatStatus = useCallback(
    (seatLabel: string, status: SeatCheckInStatus | null) => {
      setAnnotations((prev) => {
        const nextStatuses = normalizeSeatStatuses(prev.seatStatuses, prev.checkedSeats);
        if (status === null) {
          delete nextStatuses[seatLabel];
        } else {
          nextStatuses[seatLabel] = status;
        }
        const nextChecked: Record<string, boolean> = {};
        for (const [label, st] of Object.entries(nextStatuses)) {
          if (st === "present") nextChecked[label] = true;
        }
        const next: BoardingSheetAnnotations = {
          ...prev,
          sheetKey,
          updatedAt: new Date().toISOString(),
          checkedSeats: nextChecked,
          seatStatuses: nextStatuses,
        };
        persistAnnotations(next);
        return next;
      });
      setOpenMenuSeat(null);
    },
    [persistAnnotations, sheetKey]
  );

  const handleHeaderFieldChange = useCallback(
    (field: "plateOverride" | "driverNote" | "cashOrTripNote", value: string) => {
      setAnnotations((prev) => {
        const next: BoardingSheetAnnotations = {
          ...prev,
          sheetKey,
          updatedAt: new Date().toISOString(),
          [field]: value,
        };
        persistAnnotations(next);
        return next;
      });
    },
    [persistAnnotations, sheetKey]
  );

  const handleSaveSeatDescriptionWithFallback = useCallback<SaveSeatDescriptionFn>(
    async (seat, nextDescription) => {
      const overrideKey = getSeatOverrideKey(seat);
      const res = await onSaveReservationDescription(seat, nextDescription);
      if (res.ok) {
        setAnnotations((prev) => {
          if (!prev.descriptionOverrides || !Object.prototype.hasOwnProperty.call(prev.descriptionOverrides, overrideKey)) {
            return prev;
          }
          const nextOverrides = { ...prev.descriptionOverrides };
          delete nextOverrides[overrideKey];
          const next: BoardingSheetAnnotations = {
            ...prev,
            sheetKey,
            updatedAt: new Date().toISOString(),
            descriptionOverrides: nextOverrides,
          };
          persistAnnotations(next);
          return next;
        });
        return { ok: true };
      }

      if (res.lockedByBookMeBus) {
        setAnnotations((prev) => {
          const nextOverrides = {
            ...(prev.descriptionOverrides ?? {}),
            [overrideKey]: nextDescription,
          };
          const next: BoardingSheetAnnotations = {
            ...prev,
            sheetKey,
            updatedAt: new Date().toISOString(),
            descriptionOverrides: nextOverrides,
          };
          persistAnnotations(next);
          return next;
        });
        onNotifyToast?.("Saved note on Boarding Sheet (BookMeBus locked departed ticket)");
        return { ok: true, lockedByBookMeBus: true };
      }

      return res;
    },
    [onNotifyToast, onSaveReservationDescription, persistAnnotations, sheetKey]
  );

  // Boarding stats
  const allSeats = useMemo(
    () => grid.cells.flat().filter((c): c is BoardingSeatData => c !== null),
    [grid.cells]
  );
  const bookedSeats = allSeats.filter((s) => s.status !== "blank");
  const paidCount = bookedSeats.filter((s) => s.status === "paid").length;
  const holdCount = bookedSeats.filter((s) => s.status === "on_hold").length;
  const blankSeatsCount = allSeats.filter((s) => s.status === "blank").length;
  const presentCount = bookedSeats.filter(
    (s) => getSeatCheckStatus(annotations, s.label) === "present"
  ).length;
  const enRouteCount = bookedSeats.filter(
    (s) => getSeatCheckStatus(annotations, s.label) === "en_route"
  ).length;
  const wentEarlyCount = bookedSeats.filter(
    (s) => getSeatCheckStatus(annotations, s.label) === "went_early"
  ).length;
  const noShowCount = bookedSeats.filter(
    (s) => getSeatCheckStatus(annotations, s.label) === "no_show"
  ).length;
  const sortedManifestSeats = useMemo(
    () => [...allSeats].sort((a, b) => compareSeatLabels(a.label, b.label)),
    [allSeats]
  );
  const modernEmptySlots = useMemo(() => computeModernEmptySlotMap(grid.cells), [grid.cells]);
  const effectivePlate = annotations.plateOverride?.trim() || grid.plateNumber;
  const effectiveDriver = annotations.driverNote?.trim() || grid.driverSummary;
  const detailSeat = detailSeatLabel
    ? (allSeats.find((s) => s.label === detailSeatLabel) ?? null)
    : null;

  const detailModalEl = detailSeat ? (
    <SeatDetailModal
      seat={detailSeat}
      effectiveDescription={getEffectiveSeatDescription(detailSeat, annotations)}
      grid={grid}
      effectivePlate={effectivePlate}
      effectiveDriver={effectiveDriver}
      checkStatus={getSeatCheckStatus(annotations, detailSeat.label)}
      onSelectStatus={(status) => handleSelectSeatStatus(detailSeat.label, status)}
      isEditingDesc={editingDescSeat === `modal:${detailSeat.label}`}
      onStartEditDesc={() => setEditingDescSeat(`modal:${detailSeat.label}`)}
      onCancelEditDesc={() => setEditingDescSeat(null)}
      onSaveDescription={handleSaveSeatDescriptionWithFallback}
      printingSeatLabel={printingSeatLabel}
      onOpenPayConfirm={openPayConfirm}
      onPrintButtonClick={handlePrintButtonClick}
      onClose={() => {
        if (editingDescSeat === `modal:${detailSeat.label}`) {
          setEditingDescSeat(null);
        }
        setDetailSeatLabel(null);
      }}
    />
  ) : null;

  const payConfirmModalEl = payConfirmState ? (
    <PaySeatConfirmModal
      seat={payConfirmState.seat}
      afterPayAction={payConfirmState.afterPayAction}
      busy={payConfirmState.busy}
      error={payConfirmState.error}
      onConfirm={() => void handleConfirmPaySeat()}
      onCancel={() => {
        if (!payConfirmState.busy) setPayConfirmState(null);
      }}
    />
  ) : null;

  const driverPrintModalEl = driverPrintTarget ? (
    <DriverPrintModal
      targetId={driverPrintTarget.targetId}
      reservationLabel={driverPrintTarget.label}
      onClose={() => setDriverPrintTarget(null)}
    />
  ) : null;

  if (viewMode === "bmb") {
    return (
      <div className="rounded-lg border border-[#d6d6d6] bg-white p-4 text-[#333333] shadow-sm sm:p-6">
        {/* BookMeBus Centered Departure Header */}
        <div className="text-center">
          <div className="text-[25px] font-normal text-[#333333]">
            {grid.originName} - {grid.destinationName}
          </div>
          <div className="mt-3 text-[17.5px] text-[#333333]">
            Plate Number: <strong className="font-bold">{effectivePlate || "—"}</strong>
          </div>
          <div className="mt-1.5 text-[17.5px] text-[#333333]">
            Driver: <strong className="font-bold">{effectiveDriver || "—"}</strong>
          </div>
          {annotations.cashOrTripNote?.trim() && (
            <div className="mt-1 text-[17px] text-[#333333]">
              Remark: <strong className="font-bold">{annotations.cashOrTripNote.trim()}</strong>
            </div>
          )}
        </div>

        {/* Live Boarding Tallies (Always Shown) */}
        <div className="mt-3 rounded border border-[#dddddd] bg-[#f9f9f9] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[15.5px]">
            <span className="font-semibold text-[#555555]">
              {grid.bookmebusDate} • Live Boarding Tallies
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded border border-[#dddddd] bg-white px-2 py-0.5 font-semibold text-[#333333]">
                Booked: {bookedSeats.length}/{allSeats.length}
              </span>
              <span className="rounded border border-[#cce5cc] bg-[#eef9ee] px-2 py-0.5 font-semibold text-[#166534]">
                Paid: {paidCount}
              </span>
              {holdCount > 0 && (
                <span className="rounded border border-[#f5d58c] bg-[#fffbeb] px-2 py-0.5 font-semibold text-[#92400e]">
                  Hold: {holdCount}
                </span>
              )}
              <span className="rounded border border-[#b7e2c1] bg-[#dcfce7] px-2 py-0.5 font-semibold text-[#166534]">
                ✓ បេន: {presentCount}/{bookedSeats.length}
              </span>
              {enRouteCount > 0 && (
                <span className="rounded border border-[#7dd3fc] bg-[#e0f2fe] px-2 py-0.5 font-semibold text-[#075985]">
                  ○ ឡើងតាមផ្លូវ: {enRouteCount}
                </span>
              )}
              {wentEarlyCount > 0 && (
                <span className="rounded border border-[#f5d58c] bg-[#fffbeb] px-2 py-0.5 font-semibold text-[#92400e]">
                  &lt;--- ទៅមុន: {wentEarlyCount}
                </span>
              )}
              {noShowCount > 0 && (
                <span className="rounded border border-[#fda4af] bg-[#ffe4e6] px-2 py-0.5 font-semibold text-[#9f1239]">
                  ✕ មិនឃើញ: {noShowCount}
                </span>
              )}
              <span className="rounded border border-[#dddddd] bg-white px-2 py-0.5 font-semibold text-[#666666]">
                Blank: {blankSeatsCount}
              </span>
            </div>
          </div>
        </div>

        {/* Right-aligned BookMeBus Grid / List View Switcher Icons */}
        <div className="mt-2 flex justify-end">
          <div className="inline-flex overflow-hidden rounded-[3px] border border-[#cccccc] bg-white">
            <button
              type="button"
              onClick={() => onViewModeChange("bmb")}
              title="BookMeBus Original Seat Grid"
              className="inline-flex items-center justify-center border-r border-[#cccccc] bg-[#e6e6e6] px-3 py-1.5 text-[#333333] shadow-inner transition"
            >
              <BmbGridIcon />
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("table")}
              title="Passenger List Table (1–15)"
              className="inline-flex items-center justify-center bg-white px-3 py-1.5 text-[#555555] transition hover:bg-[#f5f5f5]"
            >
              <BmbListIcon />
            </button>
          </div>
        </div>

        {/* Bus station + VIP VAN + Departure Time Bar */}
        <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
          <div>
            <div className="text-[17px] text-[#333333]">
              Bus station: <strong className="text-[22px] font-bold">{grid.originName}</strong>
            </div>
            <div className="mt-1.5 inline-block bg-[#337ab7] px-3 py-1.5 text-[17px] font-medium uppercase text-white">
              {grid.vehicleType || "VIP VAN"}
            </div>
          </div>
          <div className="pb-1 text-[28px] font-bold leading-none text-[#333333]">
            {grid.selectedTrip?.departureTime ?? "—"}
          </div>
        </div>

        {/* BookMeBus Joined 1px Border Seat Grid */}
        <div className="mt-1">
          <div className="grid grid-cols-1 border-t border-l border-[#dddddd] bg-white sm:grid-cols-2 lg:grid-cols-4">
            {grid.cells.map((row, rowIndex) =>
              row.map((seat, colIndex) => {
                if (!seat) {
                  return (
                    <div
                      key={`empty-${rowIndex}-${colIndex}`}
                      className="hidden min-h-[245px] border-r border-b border-[#dddddd] bg-[#f5f5f5] lg:block"
                    />
                  );
                }

                const cellKey = `seat:${seat.label}`;
                const checkStatus = getSeatCheckStatus(annotations, seat.label);
                const isMenuOpen = openMenuSeat === seat.label;
                const openUpward = grid.cells.length > 2 && rowIndex >= grid.cells.length - 1;
                const menuPosClass = cn(
                  colIndex >= 2 ? "right-1" : "left-1",
                  openUpward ? "bottom-8" : "top-9"
                );
                const alert = alerts[seat.label];
                const phones = [seat.phone, seat.secondaryPhone].filter(Boolean).join(" / ");
                const pickupText = [seat.pickupAddress, seat.pickupNote].filter(Boolean).join(" • ");
                const issuedByText = [seat.issuer, seat.createdAt].filter(Boolean).join(" ");
                const fareText = seat.amount
                  ? `$${seat.amount}`
                  : seat.fare
                    ? `$${seat.fare}`
                    : "";
                const showPickupBadge = seat.isRequestPickup || Boolean(pickupText);

                return (
                  <div
                    key={cellKey}
                    className={cn(
                      "relative flex min-h-[245px] select-text flex-col border-r border-b border-[#dddddd] p-3 text-[16px] leading-[1.45] text-[#333333]",
                      isMenuOpen && "z-30",
                      checkStatus === "present"
                        ? "bg-[#f0fdf4]"
                        : checkStatus === "en_route"
                          ? "bg-[#f0f9ff]"
                          : checkStatus === "went_early"
                            ? "bg-[#fffbeb]"
                            : checkStatus === "no_show"
                              ? "bg-[#fff1f2]"
                              : "bg-white",
                      alert?.kind === "new_booking"
                        ? "ring-2 ring-inset ring-emerald-500"
                        : alert?.kind === "seat_changed"
                          ? "ring-2 ring-inset ring-amber-500"
                          : alert?.kind === "info_updated"
                            ? "ring-2 ring-inset ring-sky-500"
                            : ""
                    )}
                  >
                    {isMenuOpen && seat.status !== "blank" && (
                      <SeatStatusMenu
                        currentStatus={checkStatus}
                        positionClass={menuPosClass}
                        onSelect={(status) => handleSelectSeatStatus(seat.label, status)}
                      />
                    )}
                    {/* Cell Top Bar */}
                    <div className="mb-1.5 flex items-center justify-between gap-1 border-b border-[#eeeeee] pb-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-1">
                        <SeatNumberBadge
                          label={seat.label}
                          onOpenDetail={(label) => openSeatDetailModal(label, false)}
                          className={cn(
                            "inline-flex min-w-[26px] items-center justify-center rounded-[3px] px-2 py-0.5 text-[14px] font-bold leading-none",
                            getBmbSeatNumberColorClass(checkStatus)
                          )}
                        />
                        {seat.status !== "blank" && seat.bmbLegBadge && (
                          <span className="inline-flex items-center rounded-[3px] bg-[#5bc0de] px-2 py-0.5 text-[14px] font-semibold leading-none text-white">
                            {seat.bmbLegBadge}
                          </span>
                        )}
                        {seat.status !== "blank" && showPickupBadge && (
                          <span className="inline-flex items-center rounded-[3px] bg-[#5bc0de] px-2 py-0.5 text-[14px] font-semibold leading-none text-white">
                            Pickup
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {seat.reservationBadgeCode && (
                          seat.reservationUrl ? (
                            <a
                              href={seat.reservationUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[16px] font-bold text-[#333333] hover:text-[#337ab7] hover:underline"
                              title="Open reservation on BookMeBus"
                            >
                              {seat.reservationBadgeCode}
                            </a>
                          ) : (
                            <span className="text-[16px] font-bold text-[#333333]">
                              {seat.reservationBadgeCode}
                            </span>
                          )
                        )}
                        {seat.status !== "blank" && (
                          <button
                            type="button"
                            data-seat-status-trigger="true"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
                            }}
                            title="Select passenger status"
                            className={cn(
                              "inline-flex h-6 min-w-6 shrink-0 items-center justify-center whitespace-nowrap rounded-[3px] border px-1 font-bold leading-none transition",
                              checkStatus === "went_early" ? "text-[11px] tracking-tighter" : "text-[14px]",
                              checkStatus === "present"
                                ? "border-[#16a34a] bg-[#16a34a] text-white"
                                : checkStatus === "en_route"
                                  ? "border-[#0284c7] bg-[#0284c7] text-white"
                                  : checkStatus === "went_early"
                                    ? "border-[#d97706] bg-[#d97706] text-white"
                                    : checkStatus === "no_show"
                                      ? "border-[#e11d48] bg-[#e11d48] text-white"
                                      : "border-[#cccccc] bg-white text-[#cccccc] hover:border-[#16a34a] hover:text-[#16a34a]"
                            )}
                          >
                            {getSeatStatusSymbol(checkStatus)}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Diff / Live Event Banner */}
                    {alert && (
                      <div
                        className={cn(
                          "mb-1.5 flex items-center justify-between gap-1 rounded px-1.5 py-0.5 text-[13px] font-bold",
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
                        <button
                          type="button"
                          onClick={() => onDismissAlert(seat.label)}
                          aria-label="Dismiss seat alert"
                          className="shrink-0 rounded px-1 text-[13px] hover:bg-black/10"
                        >
                          ×
                        </button>
                      </div>
                    )}

                    {/* Seat Body */}
                    {seat.status === "blank" ? (
                      <div className="flex flex-1 items-center justify-center text-[14px] text-[#dddddd] select-none" />
                    ) : (
                      <div className="space-y-0.5 text-[16px] text-[#333333]">
                        <div className="flex items-center gap-1.5">
                          <BmbUserIcon />
                          <span>{seat.passengerName}</span>
                        </div>

                        {phones && (
                          <div className="flex items-center gap-1.5">
                            <BmbPhoneIcon />
                            <span>{phones}</span>
                          </div>
                        )}

                        {issuedByText && (
                          <div>
                            <span className="italic text-[#777777]">Issued by:</span>{" "}
                            {issuedByText}
                          </div>
                        )}

                        {seat.ticketType && (
                          <div>
                            <span className="italic text-[#777777]">Ticket type:</span>{" "}
                            <span className="font-bold text-[#111111]">
                              {seat.ticketType}
                              {fareText ? ` (${fareText})` : ""}
                            </span>
                          </div>
                        )}

                        {seat.referenceCode && (
                          <div>
                            <span className="italic text-[#777777]">Ref:</span>{" "}
                            {seat.referenceCode}
                          </div>
                        )}

                        {seat.email && (
                          <div className="break-all">
                            <span className="italic text-[#777777]">Email:</span> {seat.email}
                          </div>
                        )}

                        {pickupText && (
                          <div className="whitespace-pre-wrap break-words">
                            <span className="italic text-[#777777]">Pickup:</span> {pickupText}
                          </div>
                        )}

                        <EditableSeatDescription
                          seat={seat}
                          effectiveDescription={getEffectiveSeatDescription(seat, annotations)}
                          variant="bmb"
                          isEditing={false}
                          onStartEdit={() => openSeatDetailModal(seat.label, true)}
                          onCancelEdit={() => undefined}
                          onSave={handleSaveSeatDescriptionWithFallback}
                        />

                        <div>
                          <span className="italic text-[#777777]">Direction:</span>{" "}
                          {seat.direction || `${grid.originName} - ${grid.destinationName}`}
                        </div>

                        <div className="flex flex-nowrap items-center justify-between gap-1.5">
                          <div className="min-w-0 truncate">
                            <span className="italic text-[#777777]">Status:</span>{" "}
                            <span
                              className={cn(
                                "inline-flex h-6 items-center justify-center whitespace-nowrap rounded px-1.5 text-[13px] font-extrabold leading-none",
                                seat.status === "on_hold"
                                  ? "border border-amber-300 bg-amber-100 text-amber-900"
                                  : "text-[#111111]"
                              )}
                            >
                              {seat.reservationStatusText || seat.status}
                            </span>
                          </div>
                          {(seat.reservationNumber || seat.reservationUrl) && (
                            <span className="hidden shrink-0 items-center gap-1 lg:inline-flex">
                              {seat.status === "on_hold" && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPayConfirm(seat, null);
                                  }}
                                  title="Mark ON_HOLD reservation as PAID on BookMeBus"
                                  className="inline-flex h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-[3px] border border-[#d97706] bg-[#f59e0b] px-2 text-[12px] font-bold leading-none text-white hover:bg-[#d97706]"
                                >
                                  💳 Pay
                                </button>
                              )}
                              {seat.status === "paid" && (
                                <button
                                  type="button"
                                  disabled={printingSeatLabel === seat.label}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handlePrintButtonClick(seat);
                                  }}
                                  title="Click: Print original 80mm receipt • Double-click: 80mm Driver Print box"
                                  className="inline-flex h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-[3px] border border-[#cccccc] bg-[#f9f9f9] px-2 text-[12px] font-bold leading-none text-[#333333] hover:border-[#337ab7] hover:bg-[#eef6fc] hover:text-[#337ab7] disabled:opacity-50"
                                >
                                  🖨 {printingSeatLabel === seat.label ? "..." : "Print"}
                                </button>
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Synced Quick Overrides (Below Seat Grid) */}
        <div className="mt-3 rounded border border-[#dddddd] bg-[#f9f9f9] p-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[14px] font-semibold text-[#555555]">
                Vehicle Plate No. (Override &amp; Voice)
              </label>
              <input
                type="text"
                value={annotations.plateOverride ?? ""}
                onChange={(e) => handleHeaderFieldChange("plateOverride", e.target.value)}
                placeholder={grid.plateNumber || "e.g. 2AK-4062"}
                className="w-full rounded-[3px] border border-[#cccccc] bg-white px-2.5 py-1.5 font-mono text-[15.5px] font-semibold uppercase text-[#333333] focus:border-[#337ab7] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[14px] font-semibold text-[#555555]">
                Driver Name &amp; Phone (Override)
              </label>
              <input
                type="text"
                value={annotations.driverNote ?? ""}
                onChange={(e) => handleHeaderFieldChange("driverNote", e.target.value)}
                placeholder={grid.driverSummary || "e.g. បងម៉ាប់ (070213231)"}
                className="w-full rounded-[3px] border border-[#cccccc] bg-white px-2.5 py-1.5 text-[15.5px] font-medium text-[#333333] focus:border-[#337ab7] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[14px] font-semibold text-[#555555]">
                Trip / Cash Remark (Printed)
              </label>
              <input
                type="text"
                value={annotations.cashOrTripNote ?? ""}
                onChange={(e) => handleHeaderFieldChange("cashOrTripNote", e.target.value)}
                placeholder="Optional gate / cash note..."
                className="w-full rounded-[3px] border border-[#cccccc] bg-white px-2.5 py-1.5 text-[15.5px] font-medium text-[#333333] focus:border-[#337ab7] focus:outline-none"
              />
            </div>
          </div>
        </div>
        {detailModalEl}
        {payConfirmModalEl}
        {driverPrintModalEl}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Modern Tally Bar */}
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
          {effectivePlate && (
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              Plate: {effectivePlate}
            </span>
          )}
          {effectiveDriver && (
            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              Driver: {effectiveDriver}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            Booked: {bookedSeats.length}/{allSeats.length}
          </span>
          <span className="rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            Paid: {paidCount}
          </span>
          {holdCount > 0 && (
            <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              Hold: {holdCount}
            </span>
          )}
          <span className="rounded-md bg-emerald-100 px-2 py-1 font-semibold text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-200">
            ✓ បេន: {presentCount}/{bookedSeats.length}
          </span>
          {enRouteCount > 0 && (
            <span className="rounded-md bg-sky-100 px-2 py-1 font-semibold text-sky-800 dark:bg-sky-950/80 dark:text-sky-200">
              ○ ឡើងតាមផ្លូវ: {enRouteCount}
            </span>
          )}
          {wentEarlyCount > 0 && (
            <span className="rounded-md bg-amber-100 px-2 py-1 font-semibold text-amber-800 dark:bg-amber-950/80 dark:text-amber-200">
              &lt;--- ទៅមុន: {wentEarlyCount}
            </span>
          )}
          {noShowCount > 0 && (
            <span className="rounded-md bg-rose-100 px-2 py-1 font-semibold text-rose-800 dark:bg-rose-950/80 dark:text-rose-200">
              ✕ មិនឃើញ: {noShowCount}
            </span>
          )}
          <span className="rounded-md bg-slate-100 px-2 py-1 font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            Blank: {blankSeatsCount}
          </span>
        </div>
      </div>

      {/* Modern Seat Grid or Manifest Table Surface */}
      <div className="rounded-2xl border border-slate-300 bg-slate-100 p-1.5 shadow-inner lg:p-3.5 dark:border-slate-800 dark:bg-slate-900/70">
        {viewMode === "table" ? (
          <div className="overflow-x-auto rounded-xl border border-slate-300 bg-white text-slate-900 shadow-sm">
            <table className="min-w-full border-collapse text-left text-[15.5px]">
              <thead className="border-b border-slate-200 bg-slate-50 text-[14px] font-bold uppercase text-slate-600">
                <tr>
                  <th className="px-2.5 py-2 text-center">Seat</th>
                  <th className="px-2.5 py-2">Ticket / Channel</th>
                  <th className="px-2.5 py-2">Passenger &amp; Phone</th>
                  <th className="px-2.5 py-2">Type / Issued</th>
                  <th className="px-2.5 py-2">Pickup &amp; Description (Full)</th>
                  <th className="px-2.5 py-2 text-center">Status</th>
                  <th className="px-2.5 py-2 text-center">Boarded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {sortedManifestSeats.map((seat, idx) => {
                  const checkStatus = getSeatCheckStatus(annotations, seat.label);
                  const isMenuOpen = openMenuSeat === seat.label;
                  const openUpward = sortedManifestSeats.length > 3 && idx >= sortedManifestSeats.length - 2;
                  const alert = alerts[seat.label];
                  const phones = [seat.phone, seat.secondaryPhone].filter(Boolean).join(" / ");
                  const pickupText = [seat.pickupAddress, seat.pickupNote].filter(Boolean).join(" • ");
                  const fareText = seat.amount
                    ? `$${seat.amount}`
                    : seat.fare
                      ? `$${seat.fare}`
                      : "";

                  return (
                    <tr
                      key={`row:${seat.label}`}
                      className={cn(
                        alert?.kind === "new_booking"
                          ? "bg-emerald-100"
                          : alert?.kind === "seat_changed"
                            ? "bg-amber-100"
                            : alert?.kind === "info_updated"
                              ? "bg-sky-100"
                              : checkStatus === "present"
                                ? "bg-emerald-50"
                                : checkStatus === "en_route"
                                  ? "bg-sky-50"
                                  : checkStatus === "went_early"
                                    ? "bg-amber-50"
                                    : checkStatus === "no_show"
                                      ? "bg-rose-50"
                                      : seat.status === "blank"
                                        ? "bg-slate-50 text-slate-400"
                                        : "bg-white"
                      )}
                    >
                      <td className="px-2.5 py-2 text-center align-top">
                        <SeatNumberBadge
                          label={seat.label}
                          onOpenDetail={(label) => openSeatDetailModal(label, false)}
                          className={cn(
                            "inline-flex h-7 min-w-7 items-center justify-center rounded px-2 text-[14px] font-bold",
                            getModernSeatNumberColorClass(checkStatus)
                          )}
                        />
                      </td>

                      {seat.status === "blank" ? (
                        <>
                          <td colSpan={4} className="px-2.5 py-2.5 text-[15.5px] italic text-slate-400">
                            BLANK — Available seat
                            {alert && (
                              <span className="ml-2 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[13px] font-bold not-italic text-amber-900">
                                {alert.label}
                                {alert.detail ? ` • ${alert.detail}` : ""}
                              </span>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-center">—</td>
                          <td className="px-2.5 py-2 text-center">—</td>
                        </>
                      ) : (
                        <>
                          <td className="px-2.5 py-2 align-top">
                            <div className="flex flex-wrap items-center gap-1">
                              {seat.channelBadge && (
                                <span
                                  className={cn(
                                    "rounded px-1.5 py-0.5 text-[13px] font-semibold text-white",
                                    seat.channelBadge === "Agency"
                                      ? "bg-indigo-600"
                                      : seat.channelBadge === "Online"
                                        ? "bg-teal-600"
                                        : "bg-sky-500"
                                  )}
                                >
                                  {seat.channelBadge}
                                </span>
                              )}
                              {seat.reservationBadgeCode && (
                                <span className="font-mono text-[14px] font-bold text-slate-800">
                                  {seat.reservationBadgeCode}
                                </span>
                              )}
                              {seat.reservationUrl && (
                                <a
                                  href={seat.reservationUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-semibold text-blue-600 hover:underline"
                                  title="Open reservation on BookMeBus"
                                >
                                  ↗
                                </a>
                              )}
                            </div>
                            {(seat.relatedSeats || seat.referenceCode) && (
                              <div className="mt-0.5 text-[13px] text-slate-500">
                                {[
                                  seat.relatedSeats ? `Seats: ${seat.relatedSeats}` : "",
                                  seat.referenceCode ? `Ref: ${seat.referenceCode}` : "",
                                ]
                                  .filter(Boolean)
                                  .join(" • ")}
                              </div>
                            )}
                            {alert && (
                              <div className="mt-1 inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[13px] font-bold text-emerald-900">
                                <span>{alert.label}</span>
                                <button
                                  type="button"
                                  onClick={() => onDismissAlert(seat.label)}
                                  className="px-0.5 hover:text-black"
                                >
                                  ×
                                </button>
                              </div>
                            )}
                          </td>

                          <td className="px-2.5 py-2 align-top">
                            <div className="font-semibold text-slate-900">
                              {seat.passengerName || "Passenger"}
                            </div>
                            {phones && (
                              <div className="font-mono text-[14px] font-semibold text-slate-700">
                                {phones}
                              </div>
                            )}
                            {seat.email && (
                              <div className="text-[13px] text-slate-500">✉ {seat.email}</div>
                            )}
                          </td>

                          <td className="px-2.5 py-2 align-top text-[14px]">
                            {seat.ticketType && (
                              <div className="font-bold text-slate-900">
                                {seat.ticketType}
                                {fareText ? ` (${fareText})` : ""}
                              </div>
                            )}
                            {(seat.issuer || seat.createdAt) && (
                              <div className="text-[13px] text-slate-500">
                                {[seat.issuer, seat.createdAt].filter(Boolean).join(" • ")}
                              </div>
                            )}
                          </td>

                          <td className="max-w-md px-2.5 py-2 align-top">
                            {(pickupText || seat.isRequestPickup) && (
                              <div className="mb-1 rounded bg-sky-50 px-2 py-0.5 text-[14px] font-semibold text-sky-900">
                                📍 {pickupText || "Pickup requested"}
                              </div>
                            )}
                            <EditableSeatDescription
                              seat={seat}
                              effectiveDescription={getEffectiveSeatDescription(seat, annotations)}
                              variant="table"
                              isEditing={false}
                              onStartEdit={() => openSeatDetailModal(seat.label, true)}
                              onCancelEdit={() => undefined}
                              onSave={handleSaveSeatDescriptionWithFallback}
                            />
                          </td>

                          <td className="px-2.5 py-2 text-center align-top">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              {seat.status === "on_hold" &&
                                (seat.reservationNumber || seat.reservationUrl) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openPayConfirm(seat, null);
                                    }}
                                    title="Mark ON_HOLD reservation as PAID on BookMeBus"
                                    className="hidden h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded border border-amber-500 bg-amber-500 px-2 text-[12px] font-bold leading-none text-white hover:bg-amber-600 lg:inline-flex"
                                  >
                                    💳 Pay
                                  </button>
                                )}
                              {seat.status === "paid" &&
                                (seat.reservationNumber || seat.reservationUrl) && (
                                  <button
                                    type="button"
                                    disabled={printingSeatLabel === seat.label}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handlePrintButtonClick(seat);
                                    }}
                                    title="Click: Print original 80mm receipt • Double-click: 80mm Driver Print box"
                                    className="hidden h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-slate-50 px-2 text-[12px] font-bold leading-none text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 lg:inline-flex"
                                  >
                                    🖨 {printingSeatLabel === seat.label ? "..." : "Print"}
                                  </button>
                                )}
                              <span
                                className={cn(
                                  "inline-flex h-6 shrink-0 items-center justify-center whitespace-nowrap rounded px-2 text-[12px] font-extrabold uppercase leading-none tracking-wide",
                                  seat.status === "paid"
                                    ? "border border-emerald-300 bg-emerald-100 text-emerald-900"
                                    : seat.status === "on_hold"
                                      ? "border border-amber-300 bg-amber-100 text-amber-900"
                                      : "bg-slate-200 font-bold text-slate-700"
                                )}
                              >
                                {seat.reservationStatusText || seat.status}
                              </span>
                            </div>
                          </td>

                          <td className="relative px-2.5 py-2 text-center align-top">
                            <button
                              type="button"
                              data-seat-status-trigger="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
                              }}
                              title="Select passenger status"
                              className={cn(
                                "inline-flex h-8 min-w-8 items-center justify-center whitespace-nowrap rounded-md border px-1.5 font-bold leading-none transition",
                                checkStatus === "went_early" ? "text-[12px] tracking-tighter" : "text-[15.5px]",
                                checkStatus === "present"
                                  ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                                  : checkStatus === "en_route"
                                    ? "border-sky-500 bg-sky-500 text-white shadow-sm"
                                    : checkStatus === "went_early"
                                      ? "border-amber-500 bg-amber-500 text-white shadow-sm"
                                      : checkStatus === "no_show"
                                        ? "border-rose-600 bg-rose-600 text-white shadow-sm"
                                        : "border-slate-300 bg-white text-slate-400 hover:border-emerald-500 hover:text-emerald-600"
                              )}
                            >
                              {getSeatStatusSymbol(checkStatus)}
                            </button>
                            {isMenuOpen && (
                              <SeatStatusMenu
                                currentStatus={checkStatus}
                                positionClass={cn("right-1", openUpward ? "bottom-full mb-1" : "top-full mt-1")}
                                onSelect={(status) => handleSelectSeatStatus(seat.label, status)}
                              />
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          /* Modern 2D Van Seat Grid — Untruncated rounded cards */
          <div className="grid grid-cols-4 gap-1 lg:gap-2.5">
            {grid.cells.map((row, rowIndex) =>
              row.map((seat, colIndex) => {
                if (!seat) {
                  const slot = modernEmptySlots.get(`${rowIndex}:${colIndex}`);
                  if (!slot || slot.kind === "skip") {
                    return null;
                  }
                  if (slot.kind === "driver") {
                    return (
                      <div
                        key={`empty-${rowIndex}-${colIndex}`}
                        className={cn(
                          "flex min-h-[112px] select-none flex-col items-center justify-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2 text-center text-sky-900 lg:min-h-[255px] lg:gap-2 lg:rounded-xl lg:px-4 dark:border-sky-400/35 dark:bg-sky-400/10 dark:text-sky-200",
                          COL_SPAN_CLASS[slot.colSpan] ?? "col-span-2"
                        )}
                      >
                        <SteeringWheelIcon />
                        <span className="text-[12px] font-bold tracking-wide lg:text-[17px]">តៃកុងឡាន</span>
                        {(effectiveDriver || effectivePlate) && (
                          <span className="max-w-full truncate rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-800 lg:px-3 lg:py-1 lg:text-[14.5px] dark:bg-sky-400/10 dark:text-sky-200">
                            {[effectiveDriver, effectivePlate].filter(Boolean).join(" • ")}
                          </span>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div
                      key={`empty-${rowIndex}-${colIndex}`}
                      className={cn(
                        "flex min-h-[112px] select-none flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-emerald-500/35 bg-emerald-500/[0.06] px-1 text-center text-emerald-800 lg:min-h-[255px] lg:gap-2 lg:rounded-xl lg:px-3 dark:border-emerald-400/35 dark:bg-emerald-400/[0.07] dark:text-emerald-300",
                        COL_SPAN_CLASS[slot.colSpan] ?? "col-span-1",
                        ROW_SPAN_CLASS[slot.rowSpan] ?? "row-span-1"
                      )}
                    >
                      {slot.rowSpan > 1 && <WalkingCorridorIcon />}
                      <span className="text-[10.5px] font-bold leading-tight tracking-wide lg:text-[17px]">
                        {slot.isDoorway ? "ទ្វារ • ផ្លូវដើរ" : "ផ្លូវដើរ"}
                      </span>
                    </div>
                  );
                }

                const cellKey = `seat:${seat.label}`;
                const checkStatus = getSeatCheckStatus(annotations, seat.label);
                const isMenuOpen = openMenuSeat === seat.label;
                const openUpward = grid.cells.length > 2 && rowIndex >= grid.cells.length - 1;
                const menuPosClass = cn(
                  colIndex >= 2 ? "right-1" : "left-1",
                  openUpward ? "bottom-8" : "top-8"
                );
                const alert = alerts[seat.label];
                const phones = [seat.phone, seat.secondaryPhone].filter(Boolean).join(" / ");
                const pickupText = [seat.pickupAddress, seat.pickupNote].filter(Boolean).join(" • ");
                const fareText = seat.amount
                  ? `$${seat.amount}`
                  : seat.fare
                    ? `$${seat.fare}`
                    : "";

                return (
                  <div
                    key={cellKey}
                    className={cn(
                      "relative flex min-h-[112px] flex-col rounded-lg border text-slate-900 shadow-sm transition-shadow lg:min-h-[255px] lg:rounded-xl",
                      isMenuOpen && "z-30",
                      alert?.kind === "new_booking"
                        ? "border-emerald-500 bg-white ring-2 ring-emerald-400/70"
                        : alert?.kind === "seat_changed"
                          ? "border-amber-500 bg-white ring-2 ring-amber-400/80"
                          : alert?.kind === "info_updated"
                            ? "border-sky-400 bg-white ring-2 ring-sky-300/60"
                            : checkStatus === "present"
                              ? "border-emerald-400 bg-emerald-50"
                              : checkStatus === "en_route"
                                ? "border-sky-400 bg-sky-50"
                                : checkStatus === "went_early"
                                  ? "border-amber-400 bg-amber-50"
                                  : checkStatus === "no_show"
                                    ? "border-rose-400 bg-rose-50"
                                    : "border-slate-300 bg-white"
                    )}
                  >
                    {isMenuOpen && seat.status !== "blank" && (
                      <SeatStatusMenu
                        currentStatus={checkStatus}
                        positionClass={menuPosClass}
                        onSelect={(status) => handleSelectSeatStatus(seat.label, status)}
                      />
                    )}
                    {/* Compact phone view (< lg): seat, status, customer name, phone, ticket type, issuer, full description */}
                    <div className="flex flex-1 select-text flex-col gap-0.5 p-1 text-[10px] leading-tight lg:hidden">
                      <div className="flex items-center justify-between gap-0.5">
                        <SeatNumberBadge
                          label={seat.label}
                          onOpenDetail={(label) => openSeatDetailModal(label, false)}
                          className={cn(
                            "inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded px-1 text-[10.5px] font-bold",
                            getModernSeatNumberColorClass(checkStatus)
                          )}
                        />
                        {seat.status !== "blank" && (
                          <span
                            className={cn(
                              "min-w-0 truncate rounded px-0.5 text-[9px] font-extrabold uppercase",
                              seat.status === "paid"
                                ? "border border-emerald-300 bg-emerald-100 text-emerald-900"
                                : seat.status === "on_hold"
                                  ? "border border-amber-300 bg-amber-100 text-amber-900"
                                  : "bg-slate-200 text-slate-800"
                            )}
                          >
                            {seat.status === "paid"
                              ? "PAID"
                              : seat.status === "on_hold"
                                ? "HOLD"
                                : seat.reservationStatusText || seat.status}
                          </span>
                        )}
                        {seat.status !== "blank" && (
                          <button
                            type="button"
                            data-seat-status-trigger="true"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
                            }}
                            title="Select passenger status"
                            className={cn(
                              "relative z-20 inline-flex h-5 min-w-5 shrink-0 items-center justify-center whitespace-nowrap rounded border px-0.5 font-bold leading-none",
                              checkStatus === "went_early" ? "text-[9px] tracking-tighter" : "text-[11px]",
                              checkStatus === "present"
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : checkStatus === "en_route"
                                  ? "border-sky-500 bg-sky-500 text-white"
                                  : checkStatus === "went_early"
                                    ? "border-amber-500 bg-amber-500 text-white"
                                    : checkStatus === "no_show"
                                      ? "border-rose-600 bg-rose-600 text-white"
                                      : "border-slate-300 bg-white text-slate-400"
                            )}
                          >
                            {getSeatStatusSymbol(checkStatus)}
                          </button>
                        )}
                      </div>

                      {seat.status === "blank" ? (
                        <div className="flex flex-1 items-center justify-center text-[10px] font-bold tracking-wider text-slate-300">
                          BLANK
                        </div>
                      ) : (
                        <>
                          {getDisplayCustomerName(seat.passengerName) && (
                            <div
                              style={{ fontFamily: KHMER_BATTAMBANG_FONT_FAMILY }}
                              className="break-words text-[10.5px] font-bold leading-tight text-slate-950"
                            >
                              {getDisplayCustomerName(seat.passengerName)}
                            </div>
                          )}
                          {seat.phone && (
                            <div className="font-mono text-[10px] font-semibold text-slate-800">
                              {shortenPhone(seat.phone)}
                            </div>
                          )}
                          {seat.ticketType && (
                            <div className="break-words text-[10px] font-bold leading-tight text-slate-900">
                              {compactTicketType(seat.ticketType)}
                              {compactFare(fareText) ? ` • ${compactFare(fareText)}` : ""}
                            </div>
                          )}
                          {seat.issuer && (
                            <div className="truncate text-[9px] text-slate-500">
                              {compactIssuer(seat.issuer)}
                            </div>
                          )}
                          {(pickupText || seat.isRequestPickup) && (
                            <div className="rounded bg-sky-50 px-1 py-0.5 text-[9.5px] font-semibold text-sky-900">
                              📍 {pickupText || "Pickup"}
                            </div>
                          )}
                          <EditableSeatDescription
                            seat={seat}
                            effectiveDescription={getEffectiveSeatDescription(seat, annotations)}
                            variant="modern_mobile"
                            isEditing={false}
                            onStartEdit={() => openSeatDetailModal(seat.label, true)}
                            onCancelEdit={() => undefined}
                            onSave={handleSaveSeatDescriptionWithFallback}
                          />
                        </>
                      )}
                    </div>

                    <div className="hidden flex-1 select-text flex-col p-3 text-[14.5px] leading-snug lg:flex">
                      {/* Card Header */}
                      <div className="mb-1.5 flex items-start justify-between gap-1.5 border-b border-slate-100 pb-1.5">
                        <div className="flex min-w-0 flex-wrap items-center gap-1">
                          <SeatNumberBadge
                            label={seat.label}
                            onOpenDetail={(label) => openSeatDetailModal(label, false)}
                            className={cn(
                              "inline-flex h-6 min-w-6 items-center justify-center rounded px-2 text-[13px] font-bold",
                              getModernSeatNumberColorClass(checkStatus)
                            )}
                          />
                          {seat.status !== "blank" && seat.channelBadge && (
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 text-[12px] font-semibold text-white",
                                seat.channelBadge === "Agency"
                                  ? "bg-indigo-600"
                                  : seat.channelBadge === "Online"
                                    ? "bg-teal-600"
                                    : "bg-sky-500"
                              )}
                            >
                              {seat.channelBadge}
                            </span>
                          )}
                          {seat.reservationBadgeCode && (
                            <span className="break-all font-mono text-[13px] font-bold text-slate-800">
                              {seat.reservationBadgeCode}
                            </span>
                          )}
                        </div>

                        {seat.status !== "blank" && (
                          <button
                            type="button"
                            data-seat-status-trigger="true"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
                            }}
                            title="Select passenger status"
                            className={cn(
                              "relative z-20 inline-flex h-7 min-w-7 shrink-0 items-center justify-center whitespace-nowrap rounded-md border px-1 font-bold leading-none transition",
                              checkStatus === "went_early" ? "text-[11.5px] tracking-tighter" : "text-[14.5px]",
                              checkStatus === "present"
                                ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                                : checkStatus === "en_route"
                                  ? "border-sky-500 bg-sky-500 text-white shadow-sm"
                                  : checkStatus === "went_early"
                                    ? "border-amber-500 bg-amber-500 text-white shadow-sm"
                                    : checkStatus === "no_show"
                                      ? "border-rose-600 bg-rose-600 text-white shadow-sm"
                                      : "border-slate-300 bg-white text-slate-400 hover:border-emerald-500 hover:text-emerald-600"
                            )}
                          >
                            {getSeatStatusSymbol(checkStatus)}
                          </button>
                        )}
                      </div>

                      {/* Diff / Live Event Banner */}
                      {alert && (
                        <div
                          className={cn(
                            "relative z-20 mb-1 flex items-center justify-between gap-1 rounded px-1.5 py-0.5 text-[12px] font-bold",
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
                          <button
                            type="button"
                            onClick={() => onDismissAlert(seat.label)}
                            aria-label="Dismiss seat alert"
                            className="shrink-0 rounded px-1 text-[12px] hover:bg-black/10"
                          >
                            ×
                          </button>
                        </div>
                      )}

                      {/* Seat Body */}
                      {seat.status === "blank" ? (
                        <div className="flex flex-1 flex-col items-center justify-center text-center">
                          <span className="text-[17px] font-bold tracking-widest text-slate-400">
                            BLANK
                          </span>
                          <span className="mt-1 text-[12px] text-slate-400">
                            Available seat
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-1 flex-col justify-between gap-1.5">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-baseline justify-between gap-1">
                              <span className="font-semibold text-slate-900">
                                {seat.passengerName || "Passenger"}
                              </span>
                              {phones && (
                                <span className="font-mono text-[13px] font-semibold text-slate-700">
                                  {phones}
                                </span>
                              )}
                            </div>

                            {(seat.relatedSeats || seat.referenceCode) && (
                              <div className="text-[12px] text-slate-500">
                                {[
                                  seat.relatedSeats ? `Seats: ${seat.relatedSeats}` : "",
                                  seat.referenceCode ? `Ref: ${seat.referenceCode}` : "",
                                ]
                                  .filter(Boolean)
                                  .join(" • ")}
                              </div>
                            )}

                            {seat.email && (
                              <div className="break-all text-[12px] text-slate-500">
                                ✉ {seat.email}
                              </div>
                            )}

                            {(seat.issuer || seat.createdAt) && (
                              <div className="text-[12px] text-slate-500">
                                <span className="italic">Issued:</span>{" "}
                                {[seat.issuer, seat.createdAt].filter(Boolean).join(" • ")}
                              </div>
                            )}

                            {seat.ticketType && (
                              <div className="text-[12.5px] text-slate-700">
                                <span className="italic text-slate-500">Type:</span>{" "}
                                <strong className="font-bold text-slate-900">
                                  {seat.ticketType}
                                  {fareText ? ` • ${fareText}` : ""}
                                </strong>
                              </div>
                            )}

                            {(pickupText || seat.isRequestPickup) && (
                              <div className="mt-1 rounded bg-sky-50 px-2 py-1 text-[13px] font-semibold leading-snug text-sky-900">
                                📍 {pickupText || "Pickup requested"}
                              </div>
                            )}

                            <EditableSeatDescription
                              seat={seat}
                              effectiveDescription={getEffectiveSeatDescription(seat, annotations)}
                              variant="modern_desktop"
                              isEditing={false}
                              onStartEdit={() => openSeatDetailModal(seat.label, true)}
                              onCancelEdit={() => undefined}
                              onSave={handleSaveSeatDescriptionWithFallback}
                            />
                          </div>

                          <div className="mt-auto flex flex-nowrap items-center justify-between gap-1.5 border-t border-slate-100 pt-1.5 text-[12px]">
                            <span className="min-w-0 truncate text-slate-500">
                              {seat.direction || `${grid.originName} - ${grid.destinationName}`}
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {seat.status === "on_hold" &&
                                (seat.reservationNumber || seat.reservationUrl) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      openPayConfirm(seat, null);
                                    }}
                                    title="Mark ON_HOLD reservation as PAID on BookMeBus"
                                    className="relative z-20 inline-flex h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded border border-amber-500 bg-amber-500 px-2 text-[12px] font-bold leading-none text-white transition hover:bg-amber-600"
                                  >
                                    💳 Pay
                                  </button>
                                )}
                              {seat.status === "paid" &&
                                (seat.reservationNumber || seat.reservationUrl) && (
                                  <button
                                    type="button"
                                    disabled={printingSeatLabel === seat.label}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handlePrintButtonClick(seat);
                                    }}
                                    title="Click: Print original 80mm receipt • Double-click: 80mm Driver Print box"
                                    className="relative z-20 inline-flex h-6 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded border border-slate-300 bg-slate-50 px-2 text-[12px] font-bold leading-none text-slate-700 transition hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50"
                                  >
                                    🖨 {printingSeatLabel === seat.label ? "..." : "Print"}
                                  </button>
                                )}
                              <span
                                className={cn(
                                  "inline-flex h-6 shrink-0 items-center justify-center whitespace-nowrap rounded px-2 text-[12px] font-extrabold uppercase leading-none tracking-wide",
                                  seat.status === "paid"
                                    ? "border border-emerald-300 bg-emerald-100 text-emerald-900"
                                    : seat.status === "on_hold"
                                      ? "border border-amber-300 bg-amber-100 text-amber-900"
                                      : "bg-slate-200 font-bold text-slate-800"
                                )}
                              >
                                {seat.reservationStatusText || seat.status}
                              </span>
                              {seat.reservationUrl && (
                                <a
                                  href={seat.reservationUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="relative z-20 shrink-0 font-semibold text-blue-600 hover:underline"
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
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Modern Printable Driver / Plate / Trip Remark Bar */}
      <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Vehicle Plate No. (Printed &amp; Voice)
          </label>
          <input
            type="text"
            value={annotations.plateOverride ?? ""}
            onChange={(e) => handleHeaderFieldChange("plateOverride", e.target.value)}
            placeholder={grid.plateNumber || "e.g. 2AK 57-01"}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold uppercase text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Driver Name &amp; Phone (Printed)
          </label>
          <input
            type="text"
            value={annotations.driverNote ?? ""}
            onChange={(e) => handleHeaderFieldChange("driverNote", e.target.value)}
            placeholder={grid.driverSummary || "e.g. បងសំបូរ 012 345 678"}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            Trip / Cash Remark (Printed)
          </label>
          <input
            type="text"
            value={annotations.cashOrTripNote ?? ""}
            onChange={(e) => handleHeaderFieldChange("cashOrTripNote", e.target.value)}
            placeholder="Optional gate / cash note..."
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
      </div>
      {detailModalEl}
      {payConfirmModalEl}
      {driverPrintModalEl}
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
  embedded = false,
  onCloseEmbedded,
  onExternalOpenLogin,
  onOpenVoiceAnnounce,
}: BoardingWorkspaceProps) {
  const [originId, setOriginId] = useState(initialOriginId);
  const [destinationId, setDestinationId] = useState(initialDestinationId);
  const [isoDate, setIsoDate] = useState(initialIsoDate);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(
    initialGrid?.selectedTrip?.tripId ?? null
  );
  const [timeHint, setTimeHint] = useState(initialTimeHint);

  const [grid, setGrid] = useState<BoardingGridResponse>(() =>
    initialGrid ??
    createEmptyLivePlaceholderGrid(
      initialOriginId,
      initialDestinationId,
      initialBookmebusDate,
      initialIsoDate
    )
  );
  const [serverAnnotations, setServerAnnotations] = useState<BoardingSheetAnnotations | null>(
    initialAnnotations
  );
  const [remoteAnnotationsSignal, setRemoteAnnotationsSignal] =
    useState<BoardingSheetAnnotations | null>(null);

  const [viewMode, setViewMode] = useState<BoardingViewMode>("grid");
  const [autoLive, setAutoLive] = useState(true);
  const [isLoadingGrid, setIsLoadingGrid] = useState(() => !initialGrid);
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

  const hasPendingSaveRef = useRef(false);
  const localUpdatedAtRef = useRef("");
  const annotationsRef = useRef<BoardingSheetAnnotations>({
    sheetKey: "",
    updatedAt: "",
    checkedSeats: {},
  });
  const gridRef = useRef<BoardingGridResponse>(grid);
  const alertsRef = useRef<Record<string, SeatDiffAlert>>(alerts);
  const didInitialFetchRef = useRef(Boolean(initialGrid));
  const prevHasSessionRef = useRef(initialAuthStatus.hasSavedSession);

  useEffect(() => {
    gridRef.current = grid;
  }, [grid]);

  useEffect(() => {
    pruneExpiredLocalAnnotations();
  }, []);

  useEffect(() => {
    alertsRef.current = alerts;
  }, [alerts]);

  const activeSheetKey = grid.selectedTrip
    ? `bmb:${grid.isoDate}:${grid.originId}:${grid.destinationId}:${grid.selectedTrip.tripId}`
    : `bmb:${isoDate}:${originId}:${destinationId}:none`;

  const applyNewGridWithDiff = useCallback(
    (nextGrid: BoardingGridResponse, nextAnnotations?: BoardingSheetAnnotations | null) => {
      const diff = computeGridDiffAlerts(
        gridRef.current,
        nextGrid,
        alertsRef.current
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

    if (!didInitialFetchRef.current) {
      didInitialFetchRef.current = true;
      void fetchLiveGrid();
    }
  }, [fetchLiveGrid, initialAuthStatus.hasSavedSession]);

  // Live background polling every 3s. Sequential: the next poll is scheduled only after the
  // previous request finishes, so slow BookMeBus responses never overlap or arrive out of order.
  useEffect(() => {
    if (!autoLive) return;
    let cancelled = false;
    let timer: number | undefined;
    const tick = async () => {
      if (cancelled) return;
      if (document.visibilityState === "visible") {
        await fetchLiveGrid({ silent: true });
      }
      if (!cancelled) {
        timer = window.setTimeout(() => void tick(), LIVE_POLL_INTERVAL_MS);
      }
    };
    timer = window.setTimeout(() => void tick(), LIVE_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [autoLive, fetchLiveGrid]);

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

  const handleSaveReservationDescription = useCallback<SaveSeatDescriptionFn>(
    async (seat, nextDescription) => {
      const normalizedNumber = seat.reservationNumber.replace(/^R-/i, "").trim();
      try {
        const res = await fetch("/api/bookmebus/boarding/description", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reservationNumber: normalizedNumber,
            reservationUrl: seat.reservationUrl,
            description: nextDescription,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          authenticated?: boolean;
          lockedByBookMeBus?: boolean;
          description?: string;
          message?: string;
        };
        if (data.authenticated === false) {
          setAuthStatus((prev) => ({ ...prev, hasSavedSession: false }));
        }
        if (!res.ok || !data.ok) {
          return {
            ok: false,
            lockedByBookMeBus: Boolean(data.lockedByBookMeBus),
            message: data.message || "Failed to save description to BookMeBus.",
          };
        }

        const savedDesc = typeof data.description === "string" ? data.description : nextDescription;
        setGrid((prev) => ({
          ...prev,
          cells: prev.cells.map((row) =>
            row.map((cell) => {
              if (!cell) return null;
              const matchesByNumber =
                Boolean(normalizedNumber) &&
                cell.reservationNumber.replace(/^R-/i, "").trim() === normalizedNumber;
              const matchesByUrl =
                !normalizedNumber &&
                Boolean(seat.reservationUrl) &&
                cell.reservationUrl === seat.reservationUrl;
              const matchesSameSeat = cell.label === seat.label;
              if (!matchesByNumber && !matchesByUrl && !matchesSameSeat) return cell;
              return {
                ...cell,
                description: savedDesc,
                fingerprint: computeClientSeatFingerprint(cell, savedDesc),
              };
            })
          ),
        }));
        setLiveToast(
          `Updated description${normalizedNumber ? ` for #${normalizedNumber}` : ` on Seat ${seat.label}`}`
        );
        void fetchLiveGrid({ silent: true });
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          message:
            error instanceof Error ? error.message : "Failed to save description to BookMeBus.",
        };
      }
    },
    [fetchLiveGrid]
  );

  const handlePayReservation = useCallback<PayReservationFn>(
    async (seat) => {
      const normalizedNumber = seat.reservationNumber.replace(/^R-/i, "").trim();
      try {
        const res = await fetch("/api/bookmebus/boarding/pay", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reservationNumber: normalizedNumber,
            reservationUrl: seat.reservationUrl,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          authenticated?: boolean;
          message?: string;
        };
        if (data.authenticated === false) {
          setAuthStatus((prev) => ({ ...prev, hasSavedSession: false }));
        }
        if (!res.ok || !data.ok) {
          return {
            ok: false,
            message: data.message || "Failed to mark reservation as PAID on BookMeBus.",
          };
        }

        setGrid((prev) => ({
          ...prev,
          cells: prev.cells.map((row) =>
            row.map((cell) => {
              if (!cell) return null;
              const matchesByNumber =
                Boolean(normalizedNumber) &&
                cell.reservationNumber.replace(/^R-/i, "").trim() === normalizedNumber;
              const matchesByUrl =
                !normalizedNumber &&
                Boolean(seat.reservationUrl) &&
                cell.reservationUrl === seat.reservationUrl;
              const matchesSameSeat = cell.label === seat.label;
              if (!matchesByNumber && !matchesByUrl && !matchesSameSeat) return cell;
              const updated: BoardingSeatData = {
                ...cell,
                status: "paid",
                rawStatus: 1,
                reservationStatusText: "PAID",
              };
              return {
                ...updated,
                fingerprint: computeClientSeatFingerprint(updated, updated.description),
              };
            })
          ),
        }));
        setLiveToast(
          `Marked #${normalizedNumber || seat.label} as PAID on BookMeBus`
        );
        void fetchLiveGrid({ silent: true });
        return { ok: true };
      } catch (error) {
        return {
          ok: false,
          message:
            error instanceof Error
              ? error.message
              : "Failed to mark reservation as PAID on BookMeBus.",
        };
      }
    },
    [fetchLiveGrid]
  );

  const openLogin = onExternalOpenLogin ?? (() => setShowLoginModal(true));

  const handlePrintDepartureList = useCallback(() => {
    const html = buildBoardingPrintHtml({
      grid,
      annotations: annotationsRef.current,
      viewMode,
    });
    printHtmlViaHiddenFrame(html);
  }, [grid, viewMode]);

  const controlsBar = (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-3 py-2 dark:border-slate-800/80",
        !embedded && "mx-auto max-w-[1440px] sm:px-5"
      )}
    >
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
                      : trip.departureOver
                        ? "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400"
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

      {!grid.authenticated && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200">
          <span>
            {grid.message || "BookMeBus session is not connected on this device."} Connect your
            BookMeBus account to view live departures.
          </span>
          <button
            type="button"
            onClick={openLogin}
            className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700"
          >
            Login to BookMeBus
          </button>
        </div>
      )}

      {grid.authenticated && isLoadingGrid && grid.cells.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center text-sm font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          Loading live BookMeBus departure grid...
        </div>
      ) : grid.authenticated && grid.cells.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          {grid.message ||
            `No departure grid found for ${grid.originName} → ${grid.destinationName} on ${grid.bookmebusDate}.`}
        </div>
      ) : (
        <BoardingSheetSurface
          key={activeSheetKey}
          sheetKey={activeSheetKey}
          grid={grid}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          serverAnnotations={serverAnnotations}
          alerts={alerts}
          onDismissAlert={handleDismissAlert}
          hasPendingSaveRef={hasPendingSaveRef}
          localUpdatedAtRef={localUpdatedAtRef}
          annotationsRef={annotationsRef}
          remoteAnnotationsSignal={remoteAnnotationsSignal}
          onSaveReservationDescription={handleSaveReservationDescription}
          onPayReservation={handlePayReservation}
          onNotifyToast={setLiveToast}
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
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={cn(
                    "rounded-md px-2 py-1 font-semibold transition",
                    viewMode === "grid"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-600 dark:text-slate-300"
                  )}
                >
                  🚐 Modern Grid
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("bmb")}
                  className={cn(
                    "rounded-md px-2 py-1 font-semibold transition",
                    viewMode === "bmb"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-600 dark:text-slate-300"
                  )}
                >
                  📄 BMB Original
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={cn(
                    "rounded-md px-2 py-1 font-semibold transition",
                    viewMode === "table"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-600 dark:text-slate-300"
                  )}
                >
                  📋 Table (1–15)
                </button>
              </div>

              <button
                type="button"
                disabled={grid.cells.length === 0}
                onClick={handlePrintDepartureList}
                title="Print A4 Departure List (BookMeBus Format)"
                className="rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
              >
                🖨 Print A4
              </button>

              {onOpenVoiceAnnounce && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenVoiceAnnounce({
                      originId: grid.originId || originId,
                      destinationId: grid.destinationId || destinationId,
                      departureTime: grid.selectedTrip?.departureTime || timeHint || "09:00 AM",
                      plateNumber:
                        annotationsRef.current.plateOverride?.trim() || grid.plateNumber || "",
                    })
                  }
                  title="Announce this departure in Khmer & English on lobby speaker"
                  className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-950/90"
                >
                  🔊 Announce
                </button>
              )}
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
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  className={cn(
                    "rounded-md px-2 py-1 font-semibold transition",
                    viewMode === "grid"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-600 dark:text-slate-300"
                  )}
                >
                  🚐 Modern Grid
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("bmb")}
                  className={cn(
                    "rounded-md px-2 py-1 font-semibold transition",
                    viewMode === "bmb"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-600 dark:text-slate-300"
                  )}
                >
                  📄 BMB Original
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={cn(
                    "rounded-md px-2 py-1 font-semibold transition",
                    viewMode === "table"
                      ? "bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white"
                      : "text-slate-600 dark:text-slate-300"
                  )}
                >
                  📋 Table (1–15)
                </button>
              </div>

              <button
                type="button"
                disabled={grid.cells.length === 0}
                onClick={handlePrintDepartureList}
                title="Print A4 Departure List (BookMeBus Format)"
                className="rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
              >
                🖨 Print A4
              </button>

              {onOpenVoiceAnnounce && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenVoiceAnnounce({
                      originId: grid.originId || originId,
                      destinationId: grid.destinationId || destinationId,
                      departureTime: grid.selectedTrip?.departureTime || timeHint || "09:00 AM",
                      plateNumber:
                        annotationsRef.current.plateOverride?.trim() || grid.plateNumber || "",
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
