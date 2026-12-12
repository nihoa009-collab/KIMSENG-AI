import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { BoardingWorkspace } from "@/components/boarding-workspace";
import { DEMO_SHEET_KEY } from "@/lib/boarding-demo-data";
import { getBoardingSheetAnnotations } from "@/lib/boarding-store";
import { fetchBookMeBusBoardingGrid, getBookMeBusAuthStatus } from "@/lib/bookmebus-bot";
import { getDeviceIdFromServerCookies } from "@/lib/device-session";
import type { BoardingGridResponse, BoardingSheetAnnotations } from "@/types/boarding";

export const metadata: Metadata = {
  title: "Live Tablet Boarding Sheet | KS AI",
  description:
    "Tablet-ready live departure passenger sheet with seat-anchored stylus notes and real-time BookMeBus updates.",
};

interface BoardingPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getParamString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function getTodayDates(): { bookmebusDate: string; isoDate: string } {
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

function parseDateInputs(raw: string): { bookmebusDate: string; isoDate: string } {
  const trimmed = raw.trim();
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const d = dmy[1].padStart(2, "0");
    const m = dmy[2].padStart(2, "0");
    return { bookmebusDate: `${d}/${m}/${dmy[3]}`, isoDate: `${dmy[3]}-${m}-${d}` };
  }
  const ymd = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    const m = ymd[2].padStart(2, "0");
    const d = ymd[3].padStart(2, "0");
    return { bookmebusDate: `${d}/${m}/${ymd[1]}`, isoDate: `${ymd[1]}-${m}-${d}` };
  }
  return getTodayDates();
}

async function BoardingPageLoader({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();

  const sp = await searchParams;
  const originRaw = Number(getParamString(sp.origin) || "1");
  const destRaw = Number(getParamString(sp.destination) || "6");
  const originId = Number.isFinite(originRaw) && originRaw > 0 ? originRaw : 1;
  const destinationId = Number.isFinite(destRaw) && destRaw > 0 ? destRaw : 6;

  const { bookmebusDate, isoDate } = parseDateInputs(
    getParamString(sp.date) || getParamString(sp.on_date)
  );
  const timeHint = getParamString(sp.time).trim();
  const tripIdParam = Number(getParamString(sp.tripId));
  const tripId = Number.isFinite(tripIdParam) && tripIdParam > 0 ? tripIdParam : null;
  const forceDemo = getParamString(sp.demo) === "1";

  const deviceId = await getDeviceIdFromServerCookies();
  const authStatus = await getBookMeBusAuthStatus(deviceId);
  const canTryLive =
    !forceDemo &&
    (authStatus.hasSavedSession ||
      authStatus.hasSavedCredentials ||
      authStatus.hasEnvCredentials);

  let initialGrid: BoardingGridResponse | null = null;
  let initialAnnotations: BoardingSheetAnnotations | null = null;
  let initialDemoMode = !canTryLive;

  if (canTryLive) {
    initialGrid = await fetchBookMeBusBoardingGrid({
      originId,
      destinationId,
      bookmebusDate,
      tripId,
      departureTime: timeHint || null,
      deviceId,
    });

    if (!initialGrid.authenticated) {
      initialDemoMode = true;
    } else if (initialGrid.selectedTrip) {
      const sheetKey = `bmb:${initialGrid.isoDate}:${initialGrid.originId}:${initialGrid.destinationId}:${initialGrid.selectedTrip.tripId}`;
      initialAnnotations = await getBoardingSheetAnnotations(sheetKey);
    }
  }

  if (initialDemoMode) {
    initialAnnotations = await getBoardingSheetAnnotations(DEMO_SHEET_KEY);
  }

  return (
    <BoardingWorkspace
      initialGrid={initialGrid}
      initialAnnotations={initialAnnotations}
      initialAuthStatus={authStatus}
      initialOriginId={originId}
      initialDestinationId={destinationId}
      initialBookmebusDate={bookmebusDate}
      initialIsoDate={isoDate}
      initialTimeHint={timeHint}
      initialDemoMode={initialDemoMode}
    />
  );
}

export default function BoardingPage(props: BoardingPageProps) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
          <div className="rounded-xl border border-slate-200 bg-white px-6 py-4 text-sm font-medium text-slate-600 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            Loading Tablet Boarding Sheet...
          </div>
        </div>
      }
    >
      <BoardingPageLoader searchParams={props.searchParams} />
    </Suspense>
  );
}
