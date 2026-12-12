"use client";

import Link from "next/link";
import {
  buildBoardingUrlFromLiveRow,
  buildBookMeBusSellTicketsUrlFromLiveRow,
} from "@/lib/bookmebus-parser";
import { cn } from "@/lib/utils";
import type { LiveBookMeBusTransaction } from "@/types/bookmebus";

interface BookMeBusTransactionListProps {
  transactions: LiveBookMeBusTransaction[];
  totalCount: number;
  hiddenCount: number;
  errorMessage: string | null;
  isRefreshing: boolean;
  highlightNewest: boolean;
  isConnected: boolean;
  onOpenLogin: () => void;
  onRestoreAll: () => void;
  onOpenBoardingFromRow?: (trip: string, depart: string) => void;
}

export function BookMeBusTransactionList({
  transactions,
  totalCount,
  hiddenCount,
  errorMessage,
  isRefreshing,
  highlightNewest,
  isConnected,
  onOpenLogin,
  onRestoreAll,
  onOpenBoardingFromRow,
}: BookMeBusTransactionListProps) {
  if (!isConnected && transactions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 px-6 py-12 text-center dark:border-slate-800">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Connect your BookMeBus account to view live reservations.
        </p>
        <button
          type="button"
          onClick={onOpenLogin}
          className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
        >
          Login / Connect BookMeBus
        </button>
      </div>
    );
  }

  if (errorMessage && transactions.length === 0) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-6 text-center text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
        Failed to load BookMeBus reservations: {errorMessage}
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 px-6 py-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        {isRefreshing ? (
          "Loading BookMeBus reservations..."
        ) : hiddenCount > 0 ? (
          <div className="space-y-2.5">
            <p className="text-slate-700 dark:text-slate-300">
              Reservation history cleared on this dashboard. New bookings will appear here
              automatically (real reservations on{" "}
              <span className="font-mono">kimsengexpress.bookmebus.com</span> are unaffected).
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
          "No recent BookMeBus reservations found."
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
              <th className="px-3 py-2.5">Reservation</th>
              <th className="px-3 py-2.5">Trip / Depart</th>
              <th className="px-3 py-2.5">Seats &amp; Contact</th>
              <th className="px-3 py-2.5">Type / Status</th>
              <th className="px-3 py-2.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-900">
            {transactions.map((tx, idx) => {
              const isHighlighted = highlightNewest && idx === 0;
              const isHold = /hold/i.test(tx.status);
              const isPaid = /paid/i.test(tx.status);
              const openSeatsUrl =
                tx.sellTicketsUrl || buildBookMeBusSellTicketsUrlFromLiveRow(tx.trip, tx.depart);
              const boardingUrl = buildBoardingUrlFromLiveRow(tx.trip, tx.depart);

              return (
                <tr
                  key={tx.reservationNo}
                  className={cn(
                    "transition hover:bg-slate-50 dark:hover:bg-slate-800/50",
                    isHighlighted && "bg-emerald-50/70 dark:bg-emerald-950/30"
                  )}
                >
                  <td className="px-3 py-2.5 align-top">
                    {tx.detailUrl ? (
                      <a
                        href={tx.detailUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-mono font-bold text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {tx.reservationNo}
                      </a>
                    ) : (
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {tx.reservationNo}
                      </span>
                    )}
                    <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                      {tx.issuedAt}
                    </div>
                  </td>

                  <td className="px-3 py-2.5 align-top">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {tx.trip}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px]">
                      {tx.depart ? (
                        <a
                          href={openSeatsUrl}
                          target="_blank"
                          rel="noreferrer"
                          title="Open this departure date & route on BookMeBus to view seats"
                          className="text-blue-600 hover:underline dark:text-blue-400"
                        >
                          {tx.depart} ↗
                        </a>
                      ) : (
                        <span className="text-blue-600 dark:text-blue-400">—</span>
                      )}
                    </div>
                  </td>

                  <td className="px-3 py-2.5 align-top">
                    <div className="font-medium text-slate-800 dark:text-slate-200">
                      {tx.seats}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {tx.contact}
                    </div>
                  </td>

                  <td className="px-3 py-2.5 align-top">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                        isHold
                          ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300"
                          : isPaid
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
                            : "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                      )}
                    >
                      {tx.status}
                    </span>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {tx.ticketType}
                      {tx.issuer ? ` • ${tx.issuer}` : ""}
                    </div>
                  </td>

                  <td className="px-3 py-2.5 text-right align-top font-mono font-semibold text-slate-900 dark:text-slate-100">
                    <div>{tx.amount}</div>
                    <a
                      href={openSeatsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block font-sans text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Open on BookMeBus ↗
                    </a>
                    <div>
                      {onOpenBoardingFromRow ? (
                        <button
                          type="button"
                          onClick={() => onOpenBoardingFromRow(tx.trip, tx.depart)}
                          className="mt-0.5 inline-block font-sans text-[11px] font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                          Boarding List →
                        </button>
                      ) : (
                        <Link
                          href={boardingUrl}
                          className="mt-0.5 inline-block font-sans text-[11px] font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                        >
                          Tablet Boarding ↗
                        </Link>
                      )}
                    </div>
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
