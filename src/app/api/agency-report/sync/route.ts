import { metric } from "@vercel/functions";
import { connection, NextRequest, NextResponse } from "next/server";
import { NO_STORE_PRIVATE_HEADERS, getDeviceIdFromRequest } from "@/lib/device-session";
import { isAgencyStoreAvailable } from "@/lib/agency-report/store";
import { syncAgencyDay } from "@/lib/agency-report/sync";

export const maxDuration = 60;

/** POST /api/agency-report/sync  { date: "YYYY-MM-DD" } - reads one day from BookMeBus. */
export async function POST(request: NextRequest) {
  await connection();
  if (!isAgencyStoreAvailable()) {
    return NextResponse.json(
      { ok: false, error: "Database is not configured. The Agency Report needs DATABASE_URL." },
      { status: 503, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }
  let body: { date?: string } = {};
  try {
    body = (await request.json()) as { date?: string };
  } catch {
    body = {};
  }
  const date = (body.date ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json(
      { ok: false, error: "Invalid date (expected YYYY-MM-DD)." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }
  const startedAt = performance.now();
  try {
    const result = await syncAgencyDay(date, getDeviceIdFromRequest(request));
    metric("agency_report.day_synced", 1, { outcome: result.ok ? "success" : "error" });
    if (result.ok) {
      metric("agency_report.synced_seats", result.seats);
    }
    metric("agency_report.sync_duration_ms", performance.now() - startedAt);
    return NextResponse.json(
      { ...result, error: result.ok ? undefined : result.message },
      { headers: NO_STORE_PRIVATE_HEADERS }
    );
  } catch (error) {
    metric("agency_report.day_synced", 1, { outcome: "error" });
    metric("agency_report.sync_duration_ms", performance.now() - startedAt);
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Sync failed." },
      { status: 500, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }
}
