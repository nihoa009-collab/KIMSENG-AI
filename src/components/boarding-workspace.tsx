"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

const LIVE_POLL_INTERVAL_MS = 3000;
const LOCAL_STORAGE_PREFIX = "ks_boarding_sheet_v1:";

function normalizeSeatStatuses(
  rawStatuses?: Record<string, SeatCheckInStatus>,
  rawChecked?: Record<string, boolean>
): Record<string, SeatCheckInStatus> {
  const result: Record<string, SeatCheckInStatus> = {};
  if (rawStatuses && typeof rawStatuses === "object") {
    for (const [seatLabel, status] of Object.entries(rawStatuses)) {
      if (status === "present" || status === "en_route" || status === "no_show") {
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
  if (explicit === "present" || explicit === "en_route" || explicit === "no_show") {
    return explicit;
  }
  if (annotations.seatStatuses) {
    return null;
  }
  return annotations.checkedSeats[seatLabel] ? "present" : null;
}

function getSeatStatusSymbol(status: SeatCheckInStatus | null): string {
  if (status === "en_route") return "○";
  if (status === "no_show") return "✕";
  return "✓";
}

const SEAT_STATUS_OPTIONS: Array<{
  value: SeatCheckInStatus;
  symbol: string;
  khmerLabel: string;
}> = [
  { value: "present", symbol: "✓", khmerLabel: "បេន" },
  { value: "en_route", symbol: "○", khmerLabel: "ឡើងតាមផ្លូវ" },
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
        "absolute z-50 flex min-w-[162px] flex-col gap-0.5 rounded-xl border border-slate-200 bg-white p-1 text-left shadow-xl ring-1 ring-black/5",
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
                  : isActive
                    ? "bg-rose-50 text-rose-900"
                    : "text-slate-800 hover:bg-rose-50"
            )}
          >
            <span
              className={cn(
                "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[12px] font-bold leading-none",
                opt.value === "present"
                  ? isActive
                    ? "bg-emerald-600 text-white"
                    : "bg-emerald-100 text-emerald-700"
                  : opt.value === "en_route"
                    ? isActive
                      ? "bg-sky-600 text-white"
                      : "bg-sky-100 text-sky-700"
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
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[12px] text-slate-600">
              ↺
            </span>
            <span className="whitespace-nowrap">ដកចេញ</span>
          </button>
        </>
      )}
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
    return {
      sheetKey,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      checkedSeats,
      seatStatuses,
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
    const checkStatus = getSeatCheckStatus(annotations, seat.label);
    const printCheckBox =
      checkStatus === "present"
        ? "[✓]"
        : checkStatus === "en_route"
          ? "[○]"
          : checkStatus === "no_show"
            ? "[✕]"
            : "[ ]";
    const showPickupBadge = seat.isRequestPickup || Boolean(pickupText);

    return { phones, pickupText, issuedByText, fareText, checkStatus, printCheckBox, showPickupBadge };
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
        const { phones, pickupText, issuedByText, fareText, checkStatus, printCheckBox, showPickupBadge } =
          renderSeatMeta(seat);
        const rowCheckClass =
          checkStatus === "present"
            ? "checked-row"
            : checkStatus === "en_route"
              ? "en-route-row"
              : checkStatus === "no_show"
                ? "no-show-row"
                : "";
        const chanBadge = seat.bmbLegBadge
          ? `<span class="chan">${escapeHtml(seat.bmbLegBadge)}</span>`
          : "";
        const pickupBadge = showPickupBadge ? `<span class="chan">Pickup</span>` : "";

        return `
          <tr class="${rowCheckClass}">
            <td class="c-seat"><span class="seat-num">${escapeHtml(seat.label)}</span></td>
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
              ${seat.description ? `<div class="desc-line"><span class="lbl">Description:</span> <span class="bold">${escapeHtml(seat.description)}</span></div>` : ""}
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

            const { phones, pickupText, issuedByText, fareText, checkStatus, printCheckBox, showPickupBadge } =
              renderSeatMeta(seat);
            const cardCheckClass =
              checkStatus === "present"
                ? "checked"
                : checkStatus === "en_route"
                  ? "en-route"
                  : checkStatus === "no_show"
                    ? "no-show"
                    : "";
            return `
              <div class="seat-card ${cardCheckClass}">
                <div class="seat-top">
                  <div class="seat-id">
                    <span class="seat-num">${escapeHtml(seat.label)}</span>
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
                ${seat.description ? `<div class="desc-line"><span class="lbl">Description:</span> <span class="bold">${escapeHtml(seat.description)}</span></div>` : ""}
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
    }${noShowCount > 0 ? ` • ✕ មិនឃើញ: ${noShowCount}` : ""} • Blank: ${blankCount}</div>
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
  onSyncStatusChange: (status: "saved" | "saving" | "offline") => void;
  hasPendingSaveRef: React.MutableRefObject<boolean>;
  localUpdatedAtRef: React.MutableRefObject<string>;
  annotationsRef: React.MutableRefObject<BoardingSheetAnnotations>;
  remoteAnnotationsSignal: BoardingSheetAnnotations | null;
}

function BoardingSheetSurface({
  sheetKey,
  grid,
  viewMode,
  onViewModeChange,
  serverAnnotations,
  alerts,
  onDismissAlert,
  onSyncStatusChange,
  hasPendingSaveRef,
  localUpdatedAtRef,
  annotationsRef,
  remoteAnnotationsSignal,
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

  useEffect(() => {
    if (!openMenuSeat) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("[data-seat-menu-root]")) return;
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

  const handleSeatCardClick = useCallback((e: React.MouseEvent, seat: BoardingSeatData) => {
    if (seat.status === "blank") return;
    const target = e.target;
    if (target instanceof Element && target.closest("a, button, input, select, textarea, [data-seat-status-menu]")) {
      return;
    }
    if (typeof window !== "undefined" && window.getSelection()?.toString().trim()) {
      return;
    }
    setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
  }, []);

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

        {/* Synced Inputs & Live Tallies (Always Shown) */}
        <div className="mt-3 rounded border border-[#dddddd] bg-[#f9f9f9] p-3">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[15.5px]">
            <span className="font-semibold text-[#555555]">
              {grid.bookmebusDate} • Quick Overrides (Synced &amp; Printed)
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
                const multilineDesc =
                  Boolean(seat.description) &&
                  (seat.description.includes("\n") || seat.description.length > 22);

                return (
                  <div
                    key={cellKey}
                    data-seat-menu-root={isMenuOpen ? "true" : undefined}
                    onClick={(e) => handleSeatCardClick(e, seat)}
                    className={cn(
                      "relative flex min-h-[245px] select-text flex-col border-r border-b border-[#dddddd] p-3 text-[16px] leading-[1.45] text-[#333333]",
                      seat.status !== "blank" && "cursor-pointer",
                      isMenuOpen && "z-30",
                      checkStatus === "present"
                        ? "bg-[#f0fdf4]"
                        : checkStatus === "en_route"
                          ? "bg-[#f0f9ff]"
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
                        <span className="inline-flex min-w-[26px] items-center justify-center rounded-[3px] bg-[#337ab7] px-2 py-0.5 text-[14px] font-bold leading-none text-white">
                          {seat.label}
                        </span>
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
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
                            }}
                            title="Select passenger status"
                            className={cn(
                              "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border text-[14px] font-bold transition",
                              checkStatus === "present"
                                ? "border-[#16a34a] bg-[#16a34a] text-white"
                                : checkStatus === "en_route"
                                  ? "border-[#0284c7] bg-[#0284c7] text-white"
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

                        {seat.description && (
                          <div className="whitespace-pre-wrap break-words">
                            <span className="italic text-[#777777]">Description:</span>
                            {multilineDesc ? (
                              <div className="font-bold text-[#111111]">{seat.description}</div>
                            ) : (
                              <>
                                {" "}
                                <span className="font-bold text-[#111111]">{seat.description}</span>
                              </>
                            )}
                          </div>
                        )}

                        <div>
                          <span className="italic text-[#777777]">Direction:</span>{" "}
                          {seat.direction || `${grid.originName} - ${grid.destinationName}`}
                        </div>

                        <div>
                          <span className="italic text-[#777777]">Status:</span>{" "}
                          <span
                            className={cn(
                              "font-extrabold",
                              seat.status === "on_hold"
                                ? "rounded bg-amber-100 px-1.5 text-amber-900"
                                : "text-[#111111]"
                            )}
                          >
                            {seat.reservationStatusText || seat.status}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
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
                      onClick={(e) => handleSeatCardClick(e, seat)}
                      className={cn(
                        seat.status !== "blank" && "cursor-pointer",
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
                                  : checkStatus === "no_show"
                                    ? "bg-rose-50"
                                    : seat.status === "blank"
                                      ? "bg-slate-50 text-slate-400"
                                      : "bg-white"
                      )}
                    >
                      <td className="px-2.5 py-2 text-center align-top">
                        <span className="inline-flex h-7 min-w-7 items-center justify-center rounded bg-blue-600 px-2 text-[14px] font-bold text-white">
                          {seat.label}
                        </span>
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
                            {seat.description && (
                              <div className="whitespace-pre-wrap break-words rounded bg-amber-50 px-2 py-1 text-[14px] font-medium text-slate-900">
                                {seat.description}
                              </div>
                            )}
                          </td>

                          <td className="px-2.5 py-2 text-center align-top">
                            <span
                              className={cn(
                                "inline-block rounded px-2 py-0.5 text-[13px] font-extrabold uppercase",
                                seat.status === "paid"
                                  ? "border border-emerald-300 bg-emerald-100 font-extrabold text-emerald-900"
                                  : seat.status === "on_hold"
                                    ? "border border-amber-300 bg-amber-100 font-extrabold text-amber-900"
                                    : "bg-slate-200 font-bold text-slate-700"
                              )}
                            >
                              {seat.reservationStatusText || seat.status}
                            </span>
                          </td>

                          <td
                            data-seat-menu-root={isMenuOpen ? "true" : undefined}
                            className="relative px-2.5 py-2 text-center align-top"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
                              }}
                              title="Select passenger status"
                              className={cn(
                                "inline-flex h-8 w-8 items-center justify-center rounded-md border text-[15.5px] font-bold transition",
                                checkStatus === "present"
                                  ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                                  : checkStatus === "en_route"
                                    ? "border-sky-600 bg-sky-600 text-white shadow-sm"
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
                    data-seat-menu-root={isMenuOpen ? "true" : undefined}
                    onClick={(e) => handleSeatCardClick(e, seat)}
                    className={cn(
                      "relative flex min-h-[112px] flex-col rounded-lg border text-slate-900 shadow-sm transition-shadow lg:min-h-[255px] lg:rounded-xl",
                      seat.status !== "blank" && "cursor-pointer",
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
                    {/* Compact phone view (< lg): seat, status, phone, ticket type, issuer, full description */}
                    <div className="flex flex-1 select-text flex-col gap-0.5 p-1 text-[10px] leading-tight lg:hidden">
                      <div className="flex items-center justify-between gap-0.5">
                        <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded bg-blue-600 px-1 text-[10px] font-bold text-white">
                          {seat.label}
                        </span>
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
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
                            }}
                            title="Select passenger status"
                            className={cn(
                              "relative z-20 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] font-bold",
                              checkStatus === "present"
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : checkStatus === "en_route"
                                  ? "border-sky-600 bg-sky-600 text-white"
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
                          {seat.description && (
                            <div
                              style={{
                                fontFamily:
                                  '"Khmer OS Battambang", var(--font-battambang), "Battambang", "Noto Sans Khmer", sans-serif',
                              }}
                              className="whitespace-pre-wrap break-words rounded bg-amber-50 px-1 py-0.5 text-[10px] leading-snug text-slate-950"
                            >
                              {seat.description}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    <div className="hidden flex-1 select-text flex-col p-3 text-[14.5px] leading-snug lg:flex">
                      {/* Card Header */}
                      <div className="mb-1.5 flex items-start justify-between gap-1.5 border-b border-slate-100 pb-1.5">
                        <div className="flex min-w-0 flex-wrap items-center gap-1">
                          <span className="inline-flex h-6 min-w-6 items-center justify-center rounded bg-blue-600 px-2 text-[13px] font-bold text-white">
                            {seat.label}
                          </span>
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

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuSeat((prev) => (prev === seat.label ? null : seat.label));
                          }}
                          title="Select passenger status"
                          className={cn(
                            "relative z-20 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-[14.5px] font-bold transition",
                            checkStatus === "present"
                              ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                              : checkStatus === "en_route"
                                ? "border-sky-600 bg-sky-600 text-white shadow-sm"
                                : checkStatus === "no_show"
                                  ? "border-rose-600 bg-rose-600 text-white shadow-sm"
                                  : "border-slate-300 bg-white text-slate-400 hover:border-emerald-500 hover:text-emerald-600"
                          )}
                        >
                          {getSeatStatusSymbol(checkStatus)}
                        </button>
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

                            {seat.description && (
                              <div
                                style={{
                                  fontFamily:
                                    '"Khmer OS Battambang", var(--font-battambang), "Battambang", "Noto Sans Khmer", sans-serif',
                                }}
                                className="mt-1 whitespace-pre-wrap break-words rounded bg-amber-50 px-2 py-1.5 text-[14px] font-normal leading-relaxed text-slate-950"
                              >
                                {seat.description}
                              </div>
                            )}
                          </div>

                          <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-1.5 text-[12px]">
                            <span className="text-slate-500">
                              {seat.direction || `${grid.originName} - ${grid.destinationName}`}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span
                                className={cn(
                                  "rounded px-2 py-0.5 text-[12px] font-extrabold uppercase tracking-wide",
                                  seat.status === "paid"
                                    ? "border border-emerald-300 bg-emerald-100 font-extrabold text-emerald-900"
                                    : seat.status === "on_hold"
                                      ? "border border-amber-300 bg-amber-100 font-extrabold text-amber-900"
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
                  </div>
                );
              })
            )}
          </div>
        )}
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

  const [viewMode, setViewMode] = useState<BoardingViewMode>("grid");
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

    if (!demoMode && !didInitialFetchRef.current) {
      didInitialFetchRef.current = true;
      void fetchLiveGrid();
    }
  }, [demoMode, fetchLiveGrid, initialAuthStatus.hasSavedSession]);

  // Live background polling every 3s. Sequential: the next poll is scheduled only after the
  // previous request finishes, so slow BookMeBus responses never overlap or arrive out of order.
  useEffect(() => {
    if (demoMode || !autoLive) return;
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

  const openLogin = onExternalOpenLogin ?? (() => setShowLoginModal(true));

  const handlePrintDepartureList = useCallback(() => {
    const html = buildBoardingPrintHtml({
      grid,
      annotations: annotationsRef.current,
      viewMode,
    });
    printHtmlViaHiddenFrame(html);
  }, [grid, viewMode]);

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
            Test Live Updates:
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
              setLiveToast("Demo seats reset.");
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
              ? "Live Sync 3s 🟢"
              : "Live (Paused)"
            : "BookMeBus Offline"}
      </span>
      <span className="text-[11px] text-slate-500 dark:text-slate-400">
        {syncStatus === "saving"
          ? "Saving..."
          : syncStatus === "offline"
            ? "Saved locally (offline)"
            : "Synced ✓"}
      </span>
    </>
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
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          serverAnnotations={serverAnnotations}
          alerts={alerts}
          onDismissAlert={handleDismissAlert}
          onSyncStatusChange={setSyncStatus}
          hasPendingSaveRef={hasPendingSaveRef}
          localUpdatedAtRef={localUpdatedAtRef}
          annotationsRef={annotationsRef}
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
                href={grid.departureListUrl || grid.sellTicketsUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-blue-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
              >
                Original BMB ↗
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
                href={grid.departureListUrl || grid.sellTicketsUrl}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-blue-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-400"
              >
                Original BMB ↗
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
