"use client";

import { resolveLocationId } from "@/constants/routes";
import { buildKimsengTicketUrl, cn } from "@/lib/utils";
import type { LiveKimsengTransaction } from "@/types/booking";

interface TransactionListProps {
  transactions: LiveKimsengTransaction[];
  totalCount: number;
  hiddenCount: number;
  errorMessage: string | null;
  isRefreshing: boolean;
  highlightNewest: boolean;
  isConnected: boolean;
  onOpenLogin: () => void;
  onRestoreAll: () => void;
}

const TX_STATUS_MAP: Record<number, { label: string; className: string }> = {
  1: {
    label: "Pending",
    className:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300",
  },
  2: {
    label: "Reserved",
    className:
      "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300",
  },
  3: {
    label: "Confirmed",
    className:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
  4: {
    label: "Cancelled",
    className:
      "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300",
  },
  5: {
    label: "Refunded",
    className:
      "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
  },
};

function formatCreatedAt(unixSeconds: number): string {
  if (!unixSeconds) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Phnom_Penh",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(unixSeconds * 1000));
  } catch {
    return "";
  }
}

export function TransactionList({
  transactions,
  totalCount,
  hiddenCount,
  errorMessage,
  isRefreshing,
  highlightNewest,
  isConnected,
  onOpenLogin,
  onRestoreAll,
}: TransactionListProps) {
  if (!isConnected && transactions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 px-6 py-12 text-center dark:border-slate-800">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Connect your Kimseng Express account to view live transaction bookings.
        </p>
        <button
          type="button"
          onClick={onOpenLogin}
          className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
        >
          Login / Connect Kimseng
        </button>
      </div>
    );
  }

  if (errorMessage && transactions.length === 0) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-6 text-center text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
        Failed to load live transactions: {errorMessage}
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 px-6 py-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        {isRefreshing ? (
          "Loading live transactions..."
        ) : hiddenCount > 0 ? (
          <div className="space-y-2.5">
            <p className="text-slate-700 dark:text-slate-300">
              Transaction history cleared on this dashboard. New bookings will appear here
              automatically (real tickets on <span className="font-mono">admin.kimsengexpress.com</span>{" "}
              are unaffected).
            </p>
            {totalCount > 0 && (
              <button
                type="button"
                onClick={onRestoreAll}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Restore All ({totalCount})
              </button>
            )}
          </div>
        ) : (
          "No recent booking transactions found."
        )}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
      <div className="max-h-[600px] overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            <tr>
              <th className="px-3 py-2.5">Booking #</th>
              <th className="px-3 py-2.5">Route</th>
              <th className="px-3 py-2.5">Departure</th>
              <th className="px-3 py-2.5">Seat(s)</th>
              <th className="px-3 py-2.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-900">
            {transactions.map((tx, idx) => {
              const statusBadge = TX_STATUS_MAP[tx.status] ?? {
                label: `Status ${tx.status}`,
                className:
                  "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
              };
              const isHighlighted = highlightNewest && idx === 0;
              const openUrl =
                tx.targetUrl ||
                buildKimsengTicketUrl(
                  tx.departureDate,
                  resolveLocationId(tx.fromLocation),
                  resolveLocationId(tx.toLocation),
                  tx.departureTime
                );

              return (
                <tr
                  key={tx.bookingId}
                  className={cn(
                    "transition hover:bg-slate-50 dark:hover:bg-slate-800/50",
                    isHighlighted && "bg-emerald-50/70 dark:bg-emerald-950/30"
                  )}
                >
                  <td className="px-3 py-2.5 align-top">
                    <div className="font-mono font-bold text-slate-900 dark:text-white">
                      {tx.bookingNo}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold",
                          statusBadge.className
                        )}
                      >
                        {statusBadge.label}
                      </span>
                    </div>
                  </td>

                  <td className="px-3 py-2.5 align-top">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {tx.fromLocation || "?"} → {tx.toLocation || "?"}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                      {formatCreatedAt(tx.createdAt)}
                    </div>
                  </td>

                  <td className="px-3 py-2.5 align-top">
                    <div className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {tx.departureDate || "—"}
                    </div>
                    <div className="mt-0.5 font-mono font-semibold">
                      {tx.departureTime ? (
                        <a
                          href={openUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open this departure date & route on Kimseng to view seats"
                          className="text-blue-600 hover:underline dark:text-blue-400"
                        >
                          {tx.departureTime} ↗
                        </a>
                      ) : (
                        <span className="text-blue-600 dark:text-blue-400">—</span>
                      )}
                    </div>
                  </td>

                  <td className="px-3 py-2.5 align-top">
                    <div className="flex flex-wrap gap-1">
                      {tx.seats.length > 0 ? (
                        tx.seats.map((seat) => (
                          <span
                            key={seat}
                            className="inline-flex items-center rounded bg-emerald-600 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white"
                          >
                            {seat}
                          </span>
                        ))
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </div>
                  </td>

                  <td className="px-3 py-2.5 text-right align-top font-mono font-semibold text-slate-900 dark:text-slate-100">
                    <div>${tx.totalAmount.toFixed(2)}</div>
                    <a
                      href={openUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block font-sans text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Open on Kimseng ↗
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
