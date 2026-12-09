"use client";

import { useState } from "react";
import {
  BOOKMEBUS_AGENCIES,
  BOOKMEBUS_FALLBACK_CAMBODIA_PHONE,
  BOOKMEBUS_LOCATIONS,
  getBookMeBusLocationName,
} from "@/constants/bookmebus";
import { cn } from "@/lib/utils";
import type { BookingStatus } from "@/types/booking";
import type { BookMeBusQueueItem } from "@/types/bookmebus";

interface BookMeBusCardProps {
  booking: BookMeBusQueueItem;
  dryRun: boolean;
  isBusy: boolean;
  onExecute: (id: string) => Promise<void>;
  onSaveEdit: (
    id: string,
    patch: {
      ticketId?: string;
      fromId: number | null;
      toId: number | null;
      bookmebusDate: string;
      departureTime: string;
      seats: string[];
      agencyId: number | null;
      description: string;
      phoneRaw: string;
    }
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const STATUS_BADGE: Record<BookingStatus, { label: string; className: string }> = {
  queued: {
    label: "Pending Hold",
    className:
      "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  },
  processing: {
    label: "Running...",
    className:
      "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
  },
  booked: {
    label: "On Hold",
    className:
      "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  },
  dry_run_ok: {
    label: "Dry Run OK",
    className:
      "bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800",
  },
  conflict: {
    label: "Seat Conflict",
    className:
      "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
  },
  failed: {
    label: "Failed",
    className:
      "bg-red-100 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800",
  },
};

export function BookMeBusCard({
  booking,
  dryRun,
  isBusy,
  onExecute,
  onSaveEdit,
  onDelete,
}: BookMeBusCardProps) {
  const [editing, setEditing] = useState(false);
  const [ticketId, setTicketId] = useState(booking.ticketId);
  const [fromId, setFromId] = useState<string>(booking.fromId !== null ? String(booking.fromId) : "");
  const [toId, setToId] = useState<string>(booking.toId !== null ? String(booking.toId) : "");
  const [bookmebusDate, setBookmebusDate] = useState(booking.bookmebusDate);
  const [departureTime, setDepartureTime] = useState(booking.departureTime);
  const [seatsInput, setSeatsInput] = useState(booking.seats.join(", "));
  const [agencyId, setAgencyId] = useState<string>(
    booking.agencyId !== null ? String(booking.agencyId) : ""
  );
  const [description, setDescription] = useState(booking.description);
  const [phoneRaw, setPhoneRaw] = useState(booking.phoneRaw);
  const [saving, setSaving] = useState(false);

  const isPhoneEdit = booking.taskType === "edit_phone";
  const baseBadge = STATUS_BADGE[booking.status];
  const badge = isPhoneEdit
    ? {
        ...baseBadge,
        label:
          booking.status === "queued"
            ? "Pending Phone Update"
            : booking.status === "booked"
              ? "Phone Updated"
              : baseBadge.label,
      }
    : baseBadge;
  const canExecute = isPhoneEdit
    ? !isBusy &&
      booking.status !== "processing" &&
      booking.status !== "booked" &&
      Boolean(booking.ticketId.trim()) &&
      Boolean(booking.phoneRaw.trim())
    : !isBusy &&
      booking.status !== "processing" &&
      booking.status !== "booked" &&
      booking.fromId !== null &&
      booking.toId !== null &&
      booking.agencyId !== null &&
      Boolean(booking.bookmebusDate) &&
      Boolean(booking.departureTime) &&
      booking.seats.length > 0;

  const handleOpenEdit = () => {
    setTicketId(booking.ticketId);
    setFromId(booking.fromId !== null ? String(booking.fromId) : "");
    setToId(booking.toId !== null ? String(booking.toId) : "");
    setBookmebusDate(booking.bookmebusDate);
    setDepartureTime(booking.departureTime);
    setSeatsInput(booking.seats.join(", "));
    setAgencyId(booking.agencyId !== null ? String(booking.agencyId) : "");
    setDescription(booking.description);
    setPhoneRaw(booking.phoneRaw);
    setEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedSeats = seatsInput
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await onSaveEdit(booking.id, {
        ticketId: ticketId.trim(),
        fromId: fromId ? Number.parseInt(fromId, 10) : null,
        toId: toId ? Number.parseInt(toId, 10) : null,
        bookmebusDate: bookmebusDate.trim(),
        departureTime: departureTime.trim(),
        seats: parsedSeats,
        agencyId: agencyId ? Number.parseInt(agencyId, 10) : null,
        description: description.trim(),
        phoneRaw: phoneRaw.trim(),
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const routeDisplay =
    booking.fromId !== null && booking.toId !== null
      ? `${getBookMeBusLocationName(booking.fromId)} → ${getBookMeBusLocationName(booking.toId)}`
      : `${booking.fromRaw || "?"} → ${booking.toRaw || "?"}`;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold",
              badge.className
            )}
          >
            {badge.label}
          </span>
          {booking.reservationNumber && (
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              {booking.reservationNumber}
            </span>
          )}
          {typeof booking.durationMs === "number" && (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              ⚡ {(booking.durationMs / 1000).toFixed(2)}s
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {booking.reservationUrl && (
            <a
              href={booking.reservationUrl}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-medium text-emerald-600 hover:underline dark:text-emerald-400"
            >
              Open Reservation ↗
            </a>
          )}
          <a
            href={booking.targetUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Open on BookMeBus ↗
          </a>
        </div>
      </div>

      {/* Primary booking fields */}
      <div className="mt-3 grid grid-cols-2 gap-2.5 rounded-lg bg-slate-50 p-3 sm:grid-cols-4 dark:bg-slate-950/60">
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Route
          </div>
          <div className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
            {routeDisplay}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Date (DD/MM/YYYY)
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
            {booking.bookmebusDate || "Missing"}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Time
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-blue-700 dark:text-blue-400">
            {booking.departureTime ? (
              <a
                href={booking.targetUrl}
                target="_blank"
                rel="noreferrer"
                title="Open this departure date & route on BookMeBus to view seats"
                className="hover:underline"
              >
                {booking.departureTime} ↗
              </a>
            ) : (
              "Missing"
            )}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Seat(s)
          </div>
          <div className="mt-0.5 flex flex-wrap gap-1">
            {booking.seats.length > 0 ? (
              booking.seats.map((seat) => (
                <span
                  key={seat}
                  className="inline-flex items-center rounded bg-emerald-600 px-2 py-0.5 font-mono text-xs font-bold text-white"
                >
                  {seat}
                </span>
              ))
            ) : (
              <span className="text-xs font-medium text-rose-600">None</span>
            )}
          </div>
        </div>
      </div>

      {/* Agency, Description & Phone Flow */}
      <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-950/30">
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {isPhoneEdit ? "Task / Agency" : "Ticket Type / Agency"}
          </span>
          <div className="mt-0.5 font-semibold text-slate-800 dark:text-slate-200">
            {isPhoneEdit ? (
              <>
                redBus Phone Update →{" "}
                <span className="font-mono text-cyan-700 dark:text-cyan-400">
                  PNR {booking.ticketId || "—"}
                </span>
              </>
            ) : (
              <>
                Agency →{" "}
                <span className="text-indigo-700 dark:text-indigo-400">
                  {booking.agencyName || "Not matched"}
                </span>
              </>
            )}
          </div>
        </div>
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {isPhoneEdit ? "Passenger / Ref" : "Description"}
          </span>
          <div className="mt-0.5 font-mono font-semibold text-slate-800 dark:text-slate-200">
            {booking.description || "—"}
          </div>
        </div>
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            Mobile Number
          </span>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono font-semibold text-slate-800 dark:text-slate-200">
            <span>{booking.normalizedPhone || BOOKMEBUS_FALLBACK_CAMBODIA_PHONE}</span>
            {isPhoneEdit ? (
              <span className="rounded bg-cyan-100 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300">
                redBus → Edit Phone
              </span>
            ) : booking.isForeignPhone ? (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                Foreign → Hold {BOOKMEBUS_FALLBACK_CAMBODIA_PHONE} → Edit
              </span>
            ) : (
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                KH Direct
              </span>
            )}
          </div>
        </div>
      </div>

      {booking.warnings.length > 0 && (
        <div className="mt-2.5 space-y-1">
          {booking.warnings.map((warning) => (
            <div
              key={warning}
              className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300"
            >
              ⚠ {warning}
            </div>
          ))}
        </div>
      )}

      {booking.statusMessage && (
        <div
          className={cn(
            "mt-2.5 rounded-md border px-2.5 py-1.5 text-xs font-medium",
            booking.status === "booked" || booking.status === "dry_run_ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
              : booking.status === "processing"
                ? "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300"
                : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
          )}
        >
          {booking.statusMessage}
        </div>
      )}

      {editing && (
        <form
          onSubmit={handleSave}
          className="mt-3 grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4 dark:border-slate-700 dark:bg-slate-800/60"
        >
          {isPhoneEdit && (
            <label className="block text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                PNR / Reservation No.
              </span>
              <input
                type="text"
                value={ticketId}
                onChange={(e) => setTicketId(e.target.value)}
                placeholder="20987811"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
              />
            </label>
          )}

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">From</span>
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900"
            >
              <option value="">Select origin...</option>
              {BOOKMEBUS_LOCATIONS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">To</span>
            <select
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900"
            >
              <option value="">Select destination...</option>
              {BOOKMEBUS_LOCATIONS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Date (DD/MM/YYYY)
            </span>
            <input
              type="text"
              value={bookmebusDate}
              onChange={(e) => setBookmebusDate(e.target.value)}
              placeholder="02/12/2026"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
            />
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Time (hh:mm AM/PM)
            </span>
            <input
              type="text"
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              placeholder="03:30 PM"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
            />
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">Seats</span>
            <input
              type="text"
              value={seatsInput}
              onChange={(e) => setSeatsInput(e.target.value)}
              placeholder="6, 7"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
            />
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">Agency</span>
            <select
              value={agencyId}
              onChange={(e) => setAgencyId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900"
            >
              <option value="">Select agency...</option>
              {BOOKMEBUS_AGENCIES.map((ag) => (
                <option key={ag.id} value={ag.id}>
                  {ag.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">Description</span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="SUNWAY KS343385"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
            />
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">Phone</span>
            <input
              type="text"
              value={phoneRaw}
              onChange={(e) => setPhoneRaw(e.target.value)}
              placeholder="+855979015886"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
            />
          </label>

          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-4">
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Changes"}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Action Buttons */}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        {booking.status !== "booked" && (
          <button
            type="button"
            disabled={!canExecute}
            onClick={() => void onExecute(booking.id)}
            className={cn(
              "rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50",
              dryRun
                ? "bg-teal-600 hover:bg-teal-700"
                : "bg-amber-600 hover:bg-amber-700"
            )}
          >
            {booking.status === "processing"
              ? "Running..."
              : dryRun
                ? "Test Dry Run"
                : booking.status === "conflict" || booking.status === "failed"
                  ? isPhoneEdit
                    ? "Retry Update"
                    : "Retry Hold"
                  : isPhoneEdit
                    ? "Update Phone"
                    : "Approve & Hold"}
          </button>
        )}

        {booking.status !== "booked" && !editing && (
          <button
            type="button"
            disabled={isBusy}
            onClick={handleOpenEdit}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Edit
          </button>
        )}

        <button
          type="button"
          disabled={isBusy && booking.status === "processing"}
          onClick={() => void onDelete(booking.id)}
          className="ml-auto rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
        >
          Remove
        </button>
      </div>
    </div>
  );
}
