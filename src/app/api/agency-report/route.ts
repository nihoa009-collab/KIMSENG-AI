import { metric } from "@vercel/functions";
import { connection, NextRequest, NextResponse } from "next/server";
import { NO_STORE_PRIVATE_HEADERS } from "@/lib/device-session";
import {
  buildSummary,
  getMonthRows,
  getPayments,
  isAgencyStoreAvailable,
} from "@/lib/agency-report/store";
import { REGION_ORDER, type AgencyRegion } from "@/lib/agency-report/shared";

function fail(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status, headers: NO_STORE_PRIVATE_HEADERS });
}

/**
 * GET /api/agency-report?month=YYYY-MM&region=kampot            -> agency summary list
 * GET /api/agency-report?month=YYYY-MM&agency=KAMA              -> seat rows + payments of one agency
 */
export async function GET(request: NextRequest) {
  await connection();
  if (!isAgencyStoreAvailable()) {
    return fail("Database is not configured. The Agency Report needs DATABASE_URL.", 503);
  }
  const sp = request.nextUrl.searchParams;
  const month = (sp.get("month") ?? "").trim();
  if (!/^\d{4}-\d{2}$/.test(month)) return fail("Invalid month (expected YYYY-MM).");

  const agency = (sp.get("agency") ?? "").trim();
  const view = agency ? "detail" : "summary";
  const startedAt = performance.now();

  try {
    if (agency) {
      const [rows, payments] = await Promise.all([
        getMonthRows(month, { agencyKey: agency }),
        getPayments(agency),
      ]);
      metric("agency_report.loaded", 1, { outcome: "success", view });
      metric("agency_report.load_duration_ms", performance.now() - startedAt);
      return NextResponse.json({ ok: true, month, agency, rows, payments }, { headers: NO_STORE_PRIVATE_HEADERS });
    }

    const regionRaw = (sp.get("region") ?? "").trim() as AgencyRegion;
    const region = REGION_ORDER.includes(regionRaw) ? regionRaw : "phnompenh";
    const rows = await getMonthRows(month, { region });
    metric("agency_report.loaded", 1, { outcome: "success", view });
    metric("agency_report.load_duration_ms", performance.now() - startedAt);
    return NextResponse.json(
      { ok: true, month, region, summary: buildSummary(rows) },
      { headers: NO_STORE_PRIVATE_HEADERS }
    );
  } catch (error) {
    metric("agency_report.loaded", 1, { outcome: "error", view });
    metric("agency_report.load_duration_ms", performance.now() - startedAt);
    return fail(error instanceof Error ? error.message : "Failed to load Agency Report.", 500);
  }
}
