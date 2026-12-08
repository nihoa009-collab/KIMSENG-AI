"use client";

import { useState } from "react";
import { KIMSENG_LOCATIONS, getLocationName } from "@/constants/routes";
import { cn } from "@/lib/utils";
import type { BookingQueueItem, BookingStatus } from "@/types/booking";

interface BookingCardProps {
  booking: BookingQueueItem;
  dryRun: boolean;
  isBusy: boolean;
  onExecute: (id: string) => Promise<void>;
  onSaveEdit: (
    id: string,
    patch: {
      fromId: number | null;
      toId: number | null;
      kimsengDate: string;
      departureTime: string;
      seats: string[];
    }
  ) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const STATUS_BADGE: Record<BookingStatus, { label: string; className: string }> = {
  queued: {
    label: "Pending Approval",
    className:
      "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  },
  processing: {
    label: "Running...",
    className:
      "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800",
  },
  booked: {
    label: "Booked",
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

export function BookingCard({
  booking,
  dryRun,
  isBusy,
  onExecute,
  onSaveEdit,
  onDelete,
}: BookingCardProps) {
  const [editing, setEditing] = useState(false);
  const [fromId, setFromId] = useState<string>(booking.fromId !== null ? String(booking.fromId) : "");
  const [toId, setToId] = useState<string>(booking.toId !== null ? String(booking.toId) : "");
  const [kimsengDate, setKimsengDate] = useState(booking.kimsengDate);
  const [departureTime, setDepartureTime] = useState(booking.departureTime);
  const [seatsInput, setSeatsInput] = useState(booking.seats.join(", "));
  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopyPhone = (key: string, phone: string) => {
    void navigator.clipboard?.writeText(phone).then(() => {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    });
  };

  const badge = STATUS_BADGE[booking.status];
  const canExecute =
    !isBusy &&
    booking.status !== "processing" &&
    booking.status !== "booked" &&
    booking.fromId !== null &&
    booking.toId !== null &&
    Boolean(booking.kimsengDate) &&
    Boolean(booking.departureTime) &&
    booking.seats.length > 0;

  const handleOpenEdit = () => {
    setFromId(booking.fromId !== null ? String(booking.fromId) : "");
    setToId(booking.toId !== null ? String(booking.toId) : "");
    setKimsengDate(booking.kimsengDate);
    setDepartureTime(booking.departureTime);
    setSeatsInput(booking.seats.join(", "));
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
        fromId: fromId ? Number.parseInt(fromId, 10) : null,
        toId: toId ? Number.parseInt(toId, 10) : null,
        kimsengDate: kimsengDate.trim(),
        departureTime: departureTime.trim(),
        seats: parsedSeats,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const routeDisplay =
    booking.fromId !== null && booking.toId !== null
      ? `${getLocationName(booking.fromId)} → ${getLocationName(booking.toId)}`
      : `${booking.fromRaw || "?"} → ${booking.toRaw || "?"}`;

  const openTargetUrl =
    booking.departureTime && !booking.targetUrl.includes("#ks_time=")
      ? `${booking.targetUrl}#ks_time=${encodeURIComponent(booking.departureTime.trim())}`
      : booking.targetUrl;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700">
      {/* Header row */}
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
          {typeof booking.durationMs === "number" && (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              ⚡ {(booking.durationMs / 1000).toFixed(2)}s
            </span>
          )}
        </div>

        <a
          href={openTargetUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
        >
          Open on Kimseng ↗
        </a>
      </div>

      {/* 4 Critical Automation Fields */}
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
            Date (DD-MM-YYYY)
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
            {booking.kimsengDate || "Missing"}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Time
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-blue-700 dark:text-blue-400">
            {booking.departureTime ? (
              <a
                href={openTargetUrl}
                target="_blank"
                rel="noreferrer"
                title="Open this departure date & route on Kimseng to view seats"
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

      {/* Warnings & Execution status message */}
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

      {booking.conflictDetails && booking.conflictDetails.length > 0 && (
        <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50/70 p-2.5 dark:border-rose-900/60 dark:bg-rose-950/30">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
            Occupied Seat Info
          </div>
          <div className="space-y-1.5">
            {booking.conflictDetails.map((info, idx) => {
              const sourceLower = info.label.toLowerCase();
              const badgeStyle =
                sourceLower === "sunway"
                  ? "bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/70 dark:text-purple-200 dark:border-purple-800"
                  : sourceLower === "sima"
                    ? "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800"
                    : sourceLower === "kimseng"
                      ? "bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
                      : "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-800";
              const copyKey = `${info.seat}-${idx}`;

              const openTargetUrl =
    booking.departureTime && !booking.targetUrl.includes("#ks_time=")
      ? `${booking.targetUrl}#ks_time=${encodeURIComponent(booking.departureTime.trim())}`
      : booking.targetUrl;

  return (
                <div
                  key={copyKey}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rose-200/80 bg-white px-2.5 py-1.5 text-xs dark:border-rose-900/50 dark:bg-slate-900"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-rose-600 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                      Seat {info.seat}
                    </span>
                    <span
                      className={cn(
                        "rounded border px-2 py-0.5 text-xs font-semibold",
                        badgeStyle
                      )}
                    >
                      {info.label}
                    </span>
                    {info.phoneNumber && (
                      <span className="select-all font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                        {info.phoneNumber}
                      </span>
                    )}
                    {info.ticketId && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {info.ticketId}
                      </span>
                    )}
                  </div>
                  {info.phoneNumber && (
                    <button
                      type="button"
                      onClick={() => handleCopyPhone(copyKey, info.phoneNumber!)}
                      className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {copiedKey === copyKey ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Inline Editor */}
      {editing && (
        <form
          onSubmit={handleSave}
          className="mt-3 grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-700 dark:bg-slate-800/60"
        >
          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">From</span>
            <select
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-900"
            >
              <option value="">Select origin...</option>
              {KIMSENG_LOCATIONS.map((loc) => (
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
              {KIMSENG_LOCATIONS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Date (DD-MM-YYYY)
            </span>
            <input
              type="text"
              value={kimsengDate}
              onChange={(e) => setKimsengDate(e.target.value)}
              placeholder="01-12-2026"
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
              placeholder="02:30 PM"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
            />
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">Seats</span>
            <input
              type="text"
              value={seatsInput}
              onChange={(e) => setSeatsInput(e.target.value)}
              placeholder="12, 13"
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs dark:border-slate-600 dark:bg-slate-900"
            />
          </label>

          <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-5">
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
                : "bg-blue-600 hover:bg-blue-700"
            )}
          >
            {booking.status === "processing"
              ? "Running..."
              : dryRun
                ? "Test Dry Run"
                : booking.status === "conflict" || booking.status === "failed"
                  ? "Retry Approve & Book"
                  : "Approve & Book"}
          </button>
        )}

        {booking.status !== "booked" && !editing && (
          <button
            type="button"
            disabled={isBusy}
            onClick={handleOpenEdit}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Edit Route/Date/Seats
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
