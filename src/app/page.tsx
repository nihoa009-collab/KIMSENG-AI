import { Suspense } from "react";
import { connection } from "next/server";
import { PortalShell } from "@/components/portal-shell";
import {
  fetchLiveBookMeBusTransactions,
  getBookMeBusAuthStatus,
} from "@/lib/bookmebus-bot";
import {
  filterVisibleBookMeBusTransactions,
  getBookMeBusTxClearState,
  listBookMeBusBookings,
} from "@/lib/bookmebus-store";
import { getDatabaseStorageStats } from "@/lib/db";
import { getDeviceIdFromServerCookies } from "@/lib/device-session";
import { fetchLiveTransactions, getAuthStatus } from "@/lib/kimseng-bot";
import {
  filterVisibleTransactions,
  getTransactionClearState,
  listBookings,
} from "@/lib/store";

function getTodayCambodiaDates(): { bookmebusDate: string; isoDate: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date());
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  return {
    bookmebusDate: `${day}/${month}/${year}`,
    isoDate: `${year}-${month}-${day}`,
  };
}

async function DashboardDataLoader() {
  await connection();
  const deviceId = await getDeviceIdFromServerCookies();
  const todayDates = getTodayCambodiaDates();
  const [
    kimsengBookings,
    kimsengAuth,
    kimsengTxResult,
    kimsengTxClear,
    bmbBookings,
    bmbAuth,
    bmbTxResult,
    bmbTxClear,
    dbStats,
  ] = await Promise.all([
    listBookings(),
    getAuthStatus(deviceId),
    fetchLiveTransactions(30, deviceId),
    getTransactionClearState(),
    listBookMeBusBookings(),
    getBookMeBusAuthStatus(deviceId),
    fetchLiveBookMeBusTransactions(deviceId),
    getBookMeBusTxClearState(),
    getDatabaseStorageStats().catch(() => undefined),
  ]);

  const kimsengVisibleTx = filterVisibleTransactions(
    kimsengTxResult.transactions,
    kimsengTxClear
  );
  const bmbVisibleTx = filterVisibleBookMeBusTransactions(
    bmbTxResult.transactions,
    bmbTxClear
  );

  return (
    <PortalShell
      kimsengProps={{
        initialBookings: kimsengBookings,
        initialAuthStatus: kimsengAuth,
        initialTransactions: kimsengVisibleTx,
        initialTotalTransactionsCount: kimsengTxResult.transactions.length,
        initialHiddenTransactionsCount: Math.max(
          0,
          kimsengTxResult.transactions.length - kimsengVisibleTx.length
        ),
        initialTransactionsError: kimsengTxResult.ok
          ? null
          : (kimsengTxResult.message ?? null),
      }}
      bookMeBusProps={{
        initialBookings: bmbBookings,
        initialAuthStatus: bmbAuth,
        initialTransactions: bmbVisibleTx,
        initialTotalTransactionsCount: bmbTxResult.transactions.length,
        initialHiddenTransactionsCount: Math.max(
          0,
          bmbTxResult.transactions.length - bmbVisibleTx.length
        ),
        initialTransactionsError: bmbTxResult.ok
          ? null
          : (bmbTxResult.message ?? null),
      }}
      initialDbStats={dbStats}
      initialTodayDates={todayDates}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-600 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            Loading KS AI Dashboard...
          </div>
        </div>
      }
    >
      <DashboardDataLoader />
    </Suspense>
  );
}
