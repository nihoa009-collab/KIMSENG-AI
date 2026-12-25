"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  REGION_LABELS,
  REGION_ORDER,
  analyzeVouchers,
  effectiveAmount,
  formatMoney,
  isCountedRow,
  isPaidRow,
  isPendingDecision,
  isoToDisplayDate,
  roundMoney,
  type AgencyPayment,
  type AgencyRegion,
  type AgencyReportRow,
  type AgencySummaryItem,
} from "@/lib/agency-report/shared";

interface AgencyReportWorkspaceProps {
  embedded?: boolean;
  onCloseEmbedded?: () => void;
  onExternalOpenLogin?: () => void;
}

function currentPhnomPenhIso(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

interface SummaryState {
  key: string;
  items: AgencySummaryItem[];
  error: string;
}

interface RowsState {
  key: string;
  rows: AgencyReportRow[];
  payments: AgencyPayment[];
  error: string;
}

export function AgencyReportWorkspace({
  embedded = false,
  onCloseEmbedded,
  onExternalOpenLogin,
}: AgencyReportWorkspaceProps) {
  const [month, setMonth] = useState<string>(() => currentPhnomPenhIso().slice(0, 7));
  const [region, setRegion] = useState<AgencyRegion>("phnompenh");
  const [agencyKey, setAgencyKey] = useState<string>("");
  const [reloadKey, setReloadKey] = useState(0);
  const [summaryState, setSummaryState] = useState<SummaryState | null>(null);
  const [rowsState, setRowsState] = useState<RowsState | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [syncDate, setSyncDate] = useState<string>(() => currentPhnomPenhIso());
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState("");
  const [cutoffDate, setCutoffDate] = useState<string>(() => currentPhnomPenhIso());
  const stopRef = useRef(false);

  const summaryKey = `${month}|${region}|${reloadKey}`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/agency-report?month=${month}&region=${region}`, { cache: "no-store" });
        const data = (await res.json()) as { ok: boolean; error?: string; summary?: AgencySummaryItem[] };
        if (cancelled) return;
        setSummaryState({
          key: summaryKey,
          items: data.ok ? (data.summary ?? []) : [],
          error: data.ok ? "" : (data.error ?? "Failed to load report."),
        });
      } catch (error) {
        if (!cancelled) {
          setSummaryState({
            key: summaryKey,
            items: [],
            error: error instanceof Error ? error.message : "Failed to load report.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [month, region, summaryKey]);

  const summaryLoading = !summaryState || summaryState.key !== summaryKey;
  const summary = summaryState?.key === summaryKey ? summaryState : null;
  const items = useMemo(() => summary?.items ?? [], [summary]);
  const effectiveAgencyKey = items.some((i) => i.agencyKey === agencyKey)
    ? agencyKey
    : (items[0]?.agencyKey ?? "");
  const activeItem = items.find((i) => i.agencyKey === effectiveAgencyKey) ?? null;
  const rowsKey = `${month}|${effectiveAgencyKey}|${reloadKey}`;

  useEffect(() => {
    if (!effectiveAgencyKey) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/agency-report?month=${month}&agency=${encodeURIComponent(effectiveAgencyKey)}`,
          { cache: "no-store" }
        );
        const data = (await res.json()) as {
          ok: boolean;
          error?: string;
          rows?: AgencyReportRow[];
          payments?: AgencyPayment[];
        };
        if (cancelled) return;
        setRowsState({
          key: rowsKey,
          rows: data.ok ? (data.rows ?? []) : [],
          payments: data.ok ? (data.payments ?? []) : [],
          error: data.ok ? "" : (data.error ?? "Failed to load agency."),
        });
      } catch (error) {
        if (!cancelled) {
          setRowsState({
            key: rowsKey,
            rows: [],
            payments: [],
            error: error instanceof Error ? error.message : "Failed to load agency.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [month, effectiveAgencyKey, rowsKey]);

  const rowsLoading = Boolean(effectiveAgencyKey) && (!rowsState || rowsState.key !== rowsKey);
  const rowsData = rowsState?.key === rowsKey ? rowsState : null;
  const rows = useMemo(() => rowsData?.rows ?? [], [rowsData]);
  const payments = rowsData?.payments ?? [];

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const voucherAnalysis = useMemo(
    () => (activeItem?.codeKind === "voucher" ? analyzeVouchers(rows) : null),
    [activeItem, rows]
  );

  const totals = useMemo(() => {
    let pcs = 0;
    let amount = 0;
    let unpaidPcs = 0;
    let unpaidAmount = 0;
    let pending = 0;
    for (const row of rows) {
      if (isPendingDecision(row)) pending += 1;
      if (!isCountedRow(row)) continue;
      const amt = effectiveAmount(row);
      pcs += 1;
      amount += amt;
      if (row.paidId === null) {
        unpaidPcs += 1;
        unpaidAmount += amt;
      }
    }
    return { pcs, amount: roundMoney(amount), unpaidPcs, unpaidAmount: roundMoney(unpaidAmount), pending };
  }, [rows]);

  const selectAgency = (key: string) => {
    setAgencyKey(key);
    setSelected(new Set());
    setActionMessage("");
  };

  const runSync = async (dates: string[]) => {
    if (syncing) return;
    stopRef.current = false;
    setSyncing(true);
    let seats = 0;
    try {
      for (let i = 0; i < dates.length; i++) {
        if (stopRef.current) {
          setSyncMessage(`Stopped after ${i} day(s). ${seats} seats saved.`);
          break;
        }
        setSyncMessage(`Syncing ${dates[i]} (${i + 1}/${dates.length})…`);
        const data = await postJson<{
          ok: boolean;
          error?: string;
          seats?: number;
          warnings?: string[];
        }>("/api/agency-report/sync", { date: dates[i] });
        if (!data.ok) {
          setSyncMessage(`Sync failed on ${dates[i]}: ${data.error ?? "unknown error"}`);
          break;
        }
        seats += data.seats ?? 0;
        if (i === dates.length - 1) {
          const warn = data.warnings?.length ? ` Warnings: ${data.warnings.join(" ")}` : "";
          setSyncMessage(`Synced ${dates.length} day(s), ${seats} seats.${warn}`);
        }
      }
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Sync failed.");
    } finally {
      setSyncing(false);
      reload();
    }
  };

  const syncMonth = () => {
    const today = currentPhnomPenhIso();
    const last = month === today.slice(0, 7) ? Number(today.slice(8, 10)) : daysInMonth(month);
    const dates: string[] = [];
    for (let d = 1; d <= last; d++) dates.push(`${month}-${String(d).padStart(2, "0")}`);
    void runSync(dates);
  };

  const applyDecision = async (ids: string[], payload: Record<string, unknown>) => {
    if (ids.length === 0 || busy) return;
    setBusy(true);
    setActionMessage("");
    try {
      const data = await postJson<{ ok: boolean; error?: string }>("/api/agency-report/update", {
        action: "decision",
        ids,
        ...payload,
      });
      if (!data.ok) setActionMessage(data.error ?? "Update failed.");
      reload();
    } finally {
      setBusy(false);
    }
  };

  const markPaid = async (mode: "selected" | "cutoff") => {
    if (!effectiveAgencyKey || busy) return;
    const paidOn = currentPhnomPenhIso();
    const body =
      mode === "selected"
        ? { action: "pay", agencyKey: effectiveAgencyKey, paidOn, ids: [...selected] }
        : { action: "pay", agencyKey: effectiveAgencyKey, paidOn, throughDate: cutoffDate };
    if (mode === "selected" && selected.size === 0) {
      setActionMessage("Tick the seats to mark as paid first.");
      return;
    }
    setBusy(true);
    setActionMessage("");
    try {
      const data = await postJson<{ ok: boolean; error?: string; pcs?: number; amount?: number }>(
        "/api/agency-report/update",
        body
      );
      setActionMessage(
        data.ok
          ? `Marked PAID: ${data.pcs} pcs, ${formatMoney(data.amount ?? 0)}.`
          : (data.error ?? "Could not mark paid.")
      );
      setSelected(new Set());
      reload();
    } finally {
      setBusy(false);
    }
  };

  const undoPayment = async (paymentId: number) => {
    if (busy || !window.confirm("Undo this PAID record? The seats become unpaid again.")) return;
    setBusy(true);
    try {
      await postJson("/api/agency-report/update", { action: "unpay", paymentId });
      reload();
    } finally {
      setBusy(false);
    }
  };

  const editAmount = (row: AgencyReportRow) => {
    const current = row.amountOverride ?? row.amount ?? 0;
    const input = window.prompt(
      `Amount for seat ${row.seat} (${row.agencyName}). Leave empty to reset to the BookMeBus amount.`,
      String(current)
    );
    if (input === null) return;
    const trimmed = input.trim();
    if (trimmed === "") {
      void applyDecision([row.id], { amountOverride: "clear" });
      return;
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value < 0) {
      setActionMessage("Invalid amount.");
      return;
    }
    void applyDecision([row.id], { amountOverride: value });
  };

  const editNote = (row: AgencyReportRow) => {
    const input = window.prompt(`Note for seat ${row.seat}:`, row.note);
    if (input === null) return;
    void applyDecision([row.id], { note: input });
  };

  const toggleSelect = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const selectableIds = useMemo(
    () => rows.filter((r) => isCountedRow(r) && r.paidId === null).map((r) => r.id),
    [rows]
  );
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));

  const tripGroups = useMemo(() => {
    if (activeItem?.codeKind !== "trip") return [];
    const map = new Map<
      string,
      { isoDate: string; departTime: string; departMin: number; route: string; qty: number; amount: number; paid: boolean }
    >();
    for (const row of rows) {
      if (!isCountedRow(row)) continue;
      const key = `${row.isoDate}|${row.departMin}|${row.route}`;
      const g = map.get(key) ?? {
        isoDate: row.isoDate,
        departTime: row.departTime,
        departMin: row.departMin,
        route: row.route,
        qty: 0,
        amount: 0,
        paid: true,
      };
      g.qty += 1;
      g.amount += effectiveAmount(row);
      if (row.paidId === null) g.paid = false;
      map.set(key, g);
    }
    return [...map.values()].sort(
      (a, b) => a.isoDate.localeCompare(b.isoDate) || a.route.localeCompare(b.route) || a.departMin - b.departMin
    );
  }, [activeItem, rows]);

  const inputCls =
    "h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
  const btnCls =
    "inline-flex h-8 items-center gap-1 rounded-lg border px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <section
      className={cn(
        "rounded-2xl border border-slate-200 bg-white p-3 shadow-xs sm:p-4 dark:border-slate-800 dark:bg-slate-900",
        embedded && "w-full"
      )}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-base font-semibold text-slate-900 dark:text-white">Agency Report</h2>
        <input
          type="month"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setSelected(new Set());
          }}
          className={inputCls}
          aria-label="Report month"
        />
        <input
          type="date"
          value={syncDate}
          onChange={(e) => setSyncDate(e.target.value)}
          className={inputCls}
          aria-label="Date to sync"
        />
        <button
          type="button"
          disabled={syncing || !syncDate}
          onClick={() => void runSync([syncDate])}
          className={cn(btnCls, "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700")}
        >
          Sync date
        </button>
        <button
          type="button"
          disabled={syncing}
          onClick={syncMonth}
          className={cn(
            btnCls,
            "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
          )}
        >
          Sync whole month
        </button>
        {syncing && (
          <button
            type="button"
            onClick={() => {
              stopRef.current = true;
            }}
            className={cn(btnCls, "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100")}
          >
            Stop
          </button>
        )}
        <a
          href={`/api/agency-report/export?month=${month}&region=${region}`}
          className={cn(
            btnCls,
            "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          )}
        >
          Export {REGION_LABELS[region]} Excel
        </a>
        {onCloseEmbedded && (
          <button
            type="button"
            onClick={onCloseEmbedded}
            className={cn(
              btnCls,
              "ml-auto border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            )}
          >
            Close
          </button>
        )}
      </div>
      {syncMessage && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <span>{syncMessage}</span>
          {onExternalOpenLogin && /not logged into bookmebus|log in|session expired/i.test(syncMessage) && (
            <button
              type="button"
              onClick={onExternalOpenLogin}
              className="rounded-md border border-emerald-500 bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
            >
              Connect BookMeBus
            </button>
          )}
        </div>
      )}

      {/* Region tabs */}
      <div className="mt-3 flex flex-wrap gap-1.5 border-b border-slate-200 pb-2 dark:border-slate-800">
        {REGION_ORDER.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => {
              setRegion(r);
              setAgencyKey("");
              setSelected(new Set());
            }}
            className={cn(
              "h-8 rounded-lg px-3 text-xs font-semibold transition",
              region === r
                ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
            )}
          >
            {REGION_LABELS[r]}
          </button>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Agency list */}
        <div className="lg:col-span-4">
          {summaryLoading && <p className="p-2 text-xs text-slate-500">Loading…</p>}
          {summary?.error && (
            <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              {summary.error}
            </p>
          )}
          {!summaryLoading && !summary?.error && items.length === 0 && (
            <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              No data for {REGION_LABELS[region]} in {month}. Choose a date and press <b>Sync date</b> (or{" "}
              <b>Sync whole month</b>). You must be logged in to BookMeBus (same login as the Boarding List).
            </p>
          )}
          <ul className="space-y-1.5">
            {items.map((item) => (
              <li key={item.agencyKey}>
                <button
                  type="button"
                  onClick={() => selectAgency(item.agencyKey)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition",
                    effectiveAgencyKey === item.agencyKey
                      ? "border-emerald-500 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/40"
                      : "border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
                  )}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {item.agencyName}
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      {item.totalPcs} pcs · {formatMoney(item.totalAmount)} total
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    <span
                      className={cn(
                        "text-xs font-bold",
                        item.unpaidPcs > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600"
                      )}
                    >
                      {item.unpaidPcs > 0 ? `${item.unpaidPcs} pcs · ${formatMoney(item.unpaidAmount)}` : "All paid"}
                    </span>
                    {(item.issues > 0 || item.pendingNoShow > 0) && (
                      <span className="rounded-full bg-orange-100 px-1.5 text-[10px] font-semibold text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                        {item.issues + item.pendingNoShow} to check
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {/* Agency detail */}
        <div className="lg:col-span-8">
          {!effectiveAgencyKey && (
            <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              Select an agency on the left to review its seats.
            </p>
          )}
          {effectiveAgencyKey && rowsLoading && <p className="p-2 text-xs text-slate-500">Loading…</p>}
          {effectiveAgencyKey && rowsData?.error && (
            <p className="rounded-lg bg-rose-50 p-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
              {rowsData.error}
            </p>
          )}

          {effectiveAgencyKey && rowsData && !rowsData.error && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {activeItem?.agencyName ?? effectiveAgencyKey} · {month}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Total {totals.pcs} pcs · {formatMoney(totals.amount)} — Unpaid{" "}
                    <b className="text-amber-600 dark:text-amber-400">
                      {totals.unpaidPcs} pcs · {formatMoney(totals.unpaidAmount)}
                    </b>
                    {totals.pending > 0 && (
                      <span className="ml-2 font-semibold text-orange-600">
                        · {totals.pending} no-show seat(s) waiting for your decision
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={`/api/agency-report/export?month=${month}&agency=${encodeURIComponent(effectiveAgencyKey)}`}
                    className={cn(
                      btnCls,
                      "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    )}
                  >
                    Export Statement (.xlsx)
                  </a>
                  <button
                    type="button"
                    disabled={busy || selected.size === 0}
                    onClick={() => void markPaid("selected")}
                    className={cn(btnCls, "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700")}
                  >
                    Mark selected PAID ({selected.size})
                  </button>
                  <input
                    type="date"
                    value={cutoffDate}
                    onChange={(e) => setCutoffDate(e.target.value)}
                    className={inputCls}
                    aria-label="Paid up to date"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Mark every unpaid seat up to ${cutoffDate} as PAID?`)) void markPaid("cutoff");
                    }}
                    className={cn(
                      btnCls,
                      "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                    )}
                  >
                    PAID up to date
                  </button>
                </div>
              </div>

              {actionMessage && (
                <p className="rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {actionMessage}
                </p>
              )}

              {voucherAnalysis && voucherAnalysis.gaps.length > 0 && (
                <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <b>Voucher sequence check:</b>
                  <ul className="ml-4 list-disc">
                    {voucherAnalysis.gaps.slice(0, 12).map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Trip summary table (APP / REDBUS / BOOKMEBUS) */}
              {activeItem?.codeKind === "trip" && (
                <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-left dark:bg-slate-800">
                      <tr>
                        <th className="px-2 py-1.5">Date</th>
                        <th className="px-2 py-1.5">Time</th>
                        <th className="px-2 py-1.5">Route</th>
                        <th className="px-2 py-1.5 text-right">Qty</th>
                        <th className="px-2 py-1.5 text-right">Amount</th>
                        <th className="px-2 py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tripGroups.map((g) => (
                        <tr key={`${g.isoDate}|${g.departMin}|${g.route}`} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="px-2 py-1">{isoToDisplayDate(g.isoDate)}</td>
                          <td className="px-2 py-1">{g.departTime}</td>
                          <td className="px-2 py-1">{g.route}</td>
                          <td className="px-2 py-1 text-right font-semibold">{g.qty}</td>
                          <td className="px-2 py-1 text-right">{formatMoney(g.amount)}</td>
                          <td className="px-2 py-1">
                            {g.paid ? (
                              <span className="rounded bg-emerald-100 px-1.5 font-semibold text-emerald-700">PAID</span>
                            ) : (
                              ""
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Seat ledger (agencies, website, 1 2 GO ...) */}
              {activeItem?.codeKind !== "trip" && (
                <div className="max-h-[60vh] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-100 text-left dark:bg-slate-800">
                      <tr>
                        <th className="px-2 py-1.5">
                          <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={() => setSelected(allSelected ? new Set() : new Set(selectableIds))}
                            aria-label="Select all unpaid"
                          />
                        </th>
                        <th className="px-2 py-1.5">Date</th>
                        <th className="px-2 py-1.5">Seat</th>
                        <th className="px-2 py-1.5">Time</th>
                        <th className="px-2 py-1.5">Route</th>
                        <th className="px-2 py-1.5">{activeItem?.codeKind === "voucher" ? "Voucher" : "Reservation"}</th>
                        <th className="px-2 py-1.5 text-right">Amount</th>
                        <th className="px-2 py-1.5">Check</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const issues = voucherAnalysis?.rowIssues.get(row.id) ?? [];
                        const pending = isPendingDecision(row);
                        const counted = isCountedRow(row);
                        const missingAmount = isPaidRow(row) && row.amount === null && row.amountOverride === null;
                        return (
                          <tr
                            key={row.id}
                            className={cn(
                              "border-t border-slate-100 dark:border-slate-800",
                              pending && "bg-orange-50 dark:bg-orange-950/30",
                              row.paidId !== null && "bg-emerald-50/60 dark:bg-emerald-950/20",
                              row.status !== "paid" && "opacity-60"
                            )}
                          >
                            <td className="px-2 py-1">
                              {counted && row.paidId === null && (
                                <input
                                  type="checkbox"
                                  checked={selected.has(row.id)}
                                  onChange={() => toggleSelect(row.id)}
                                  aria-label={`Select seat ${row.seat}`}
                                />
                              )}
                            </td>
                            <td className="px-2 py-1 whitespace-nowrap">{isoToDisplayDate(row.isoDate)}</td>
                            <td className="px-2 py-1">{row.seat}</td>
                            <td className="px-2 py-1 whitespace-nowrap">{row.departTime}</td>
                            <td className="px-2 py-1">{row.route}</td>
                            <td className="px-2 py-1 font-mono" title={row.description}>
                              {row.voucher || (row.codeKind === "voucher" ? "—" : "")}
                            </td>
                            <td className="px-2 py-1 text-right">
                              <button
                                type="button"
                                disabled={row.paidId !== null}
                                onClick={() => editAmount(row)}
                                title="Click to edit the amount"
                                className={cn(
                                  "rounded px-1 hover:bg-slate-100 dark:hover:bg-slate-800",
                                  row.amountOverride !== null && "font-bold text-sky-600",
                                  row.charge === "free" && "line-through opacity-60"
                                )}
                              >
                                {missingAmount ? "?" : formatMoney(row.amountOverride ?? row.amount ?? 0)}
                              </button>
                            </td>
                            <td className="px-2 py-1">
                              <div className="flex flex-wrap items-center gap-1">
                                {row.paidId !== null && (
                                  <span className="rounded bg-emerald-100 px-1.5 font-semibold text-emerald-700">PAID</span>
                                )}
                                {row.status === "on_hold" && (
                                  <span className="rounded bg-slate-200 px-1.5 text-slate-700">ON HOLD</span>
                                )}
                                {row.noShow && (
                                  <span className="rounded bg-orange-100 px-1.5 font-semibold text-orange-700">NO-SHOW</span>
                                )}
                                {row.noShow && row.paidId === null && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void applyDecision([row.id], { charge: "charge" })}
                                      className={cn(
                                        "rounded border px-1.5 text-[10px] font-semibold",
                                        row.charge === "charge"
                                          ? "border-emerald-600 bg-emerald-600 text-white"
                                          : "border-slate-300 text-slate-600"
                                      )}
                                    >
                                      Charge
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void applyDecision([row.id], { charge: "free" })}
                                      className={cn(
                                        "rounded border px-1.5 text-[10px] font-semibold",
                                        row.charge === "free"
                                          ? "border-rose-600 bg-rose-600 text-white"
                                          : "border-slate-300 text-slate-600"
                                      )}
                                    >
                                      Don&apos;t charge
                                    </button>
                                  </>
                                )}
                                {missingAmount && (
                                  <span className="rounded bg-rose-100 px-1.5 text-rose-700">no amount</span>
                                )}
                                {issues.map((text) => (
                                  <span key={text} className="rounded bg-amber-100 px-1.5 text-amber-800">
                                    {text}
                                  </span>
                                ))}
                                <button
                                  type="button"
                                  onClick={() => editNote(row)}
                                  className="text-[10px] text-slate-400 underline hover:text-slate-600"
                                  title={row.note || "Add note"}
                                >
                                  {row.note ? `📝 ${row.note.slice(0, 24)}` : "+ note"}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {payments.length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-bold text-slate-700 dark:text-slate-200">Payment history</h4>
                  <ul className="space-y-1">
                    {payments.map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-1 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"
                      >
                        <span>
                          PAID {p.paidOn} · {p.pcs} pcs · {formatMoney(p.amount)}
                        </span>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void undoPayment(p.id)}
                          className="text-[11px] underline"
                        >
                          Undo
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
