import { metric } from "@vercel/functions";
import { connection, NextRequest, NextResponse } from "next/server";
import { getBoardingSheetAnnotations } from "@/lib/boarding-store";
import { fetchBookMeBusBoardingGrid } from "@/lib/bookmebus-bot";
import { NO_STORE_PRIVATE_HEADERS, getDeviceIdFromRequest } from "@/lib/device-session";

function getTodayBookMeBusDate(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(new Date());
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  return `${day}/${month}/${year}`;
}

function normalizeDateParam(raw: string | null): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return getTodayBookMeBusDate();

  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[1].padStart(2, "0")}/${dmy[2].padStart(2, "0")}/${dmy[3]}`;
  }

  const ymd = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    return `${ymd[3].padStart(2, "0")}/${ymd[2].padStart(2, "0")}/${ymd[1]}`;
  }

  return getTodayBookMeBusDate();
}

export async function GET(request: NextRequest) {
  await connection();
  const deviceId = getDeviceIdFromRequest(request);
  const sp = request.nextUrl.searchParams;

  const originRaw = Number(sp.get("origin") ?? "1");
  const destRaw = Number(sp.get("destination") ?? "6");
  const originId = Number.isFinite(originRaw) && originRaw > 0 ? originRaw : 1;
  const destinationId = Number.isFinite(destRaw) && destRaw > 0 ? destRaw : 6;
  const bookmebusDate = normalizeDateParam(sp.get("date") ?? sp.get("on_date"));

  const tripIdParam = sp.get("tripId");
  const tripIdNum = tripIdParam ? Number(tripIdParam) : NaN;
  const tripId = Number.isFinite(tripIdNum) && tripIdNum > 0 ? tripIdNum : null;
  const departureTime = sp.get("time")?.trim() || null;
  const includeNotes = sp.get("includeNotes") !== "0";

  const startedAt = performance.now();
  const grid = await fetchBookMeBusBoardingGrid({
    originId,
    destinationId,
    bookmebusDate,
    tripId,
    departureTime,
    deviceId,
  });
  metric("boarding.grid_loaded", 1, {
    outcome: grid.ok ? "success" : !grid.authenticated ? "unauthenticated" : "error",
  });
  metric("boarding.grid_load_duration_ms", performance.now() - startedAt);

  const sheetKey = grid.selectedTrip
    ? `bmb:${grid.isoDate}:${grid.originId}:${grid.destinationId}:${grid.selectedTrip.tripId}`
    : "";

  const annotations =
    sheetKey && includeNotes ? await getBoardingSheetAnnotations(sheetKey) : null;

  return NextResponse.json(
    {
      ...grid,
      sheetKey,
      annotations,
    },
    { headers: NO_STORE_PRIVATE_HEADERS }
  );
}
