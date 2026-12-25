import { metric } from "@vercel/functions";
import { connection, NextRequest, NextResponse } from "next/server";
import { NO_STORE_PRIVATE_HEADERS } from "@/lib/device-session";
import { buildAgencyStatementWorkbook, buildRegionWorkbook } from "@/lib/agency-report/export";
import { getMonthRows, getPaymentsByIds, isAgencyStoreAvailable } from "@/lib/agency-report/store";
import { REGION_ORDER, type AgencyRegion } from "@/lib/agency-report/shared";

function buildContentDisposition(fileName: string): string {
  const asciiFallback =
    fileName
      .replace(/[^\x20-\x7E]/g, "")
      .replace(/["\\]/g, "")
      .replace(/\s+/g, " ")
      .trim() || "agency-report.xlsx";
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (ch) =>
    `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * GET /api/agency-report/export?month=YYYY-MM&region=kampot  -> regional workbook .xlsx
 * GET /api/agency-report/export?month=YYYY-MM&agency=KAMA    -> single-agency statement .xlsx
 */
export async function GET(request: NextRequest) {
  await connection();
  const fail = (error: string, status = 400) =>
    NextResponse.json({ ok: false, error }, { status, headers: NO_STORE_PRIVATE_HEADERS });
  if (!isAgencyStoreAvailable()) return fail("Database is not configured.", 503);

  const month = (request.nextUrl.searchParams.get("month") ?? "").trim();
  if (!/^\d{4}-\d{2}$/.test(month)) return fail("Invalid month (expected YYYY-MM).");

  const agency = (request.nextUrl.searchParams.get("agency") ?? "").trim();
  const region = (request.nextUrl.searchParams.get("region") ?? "").trim() as AgencyRegion;

  if (!agency && !REGION_ORDER.includes(region)) {
    return fail("Invalid region.");
  }

  const scope = agency ? "agency" : "region";
  try {
    if (agency) {
      const rows = await getMonthRows(month, { agencyKey: agency });
      const paymentIds = [...new Set(rows.map((r) => r.paidId).filter((x): x is number => x !== null))];
      const payments = await getPaymentsByIds(paymentIds);
      const { fileName, data } = buildAgencyStatementWorkbook(
        rows[0]?.agencyName ?? agency,
        month,
        rows,
        payments
      );
      metric("agency_report.exported", 1, { scope, outcome: "success" });
      return new NextResponse(new Uint8Array(data), {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": buildContentDisposition(fileName),
          "Cache-Control": "no-store, private",
        },
      });
    }

    const rows = await getMonthRows(month, { region });
    const paymentIds = [...new Set(rows.map((r) => r.paidId).filter((x): x is number => x !== null))];
    const payments = await getPaymentsByIds(paymentIds);
    const { fileName, data } = buildRegionWorkbook(region, month, rows, payments);
    metric("agency_report.exported", 1, { scope, outcome: "success" });
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": buildContentDisposition(fileName),
        "Cache-Control": "no-store, private",
      },
    });
  } catch (error) {
    metric("agency_report.exported", 1, { scope, outcome: "error" });
    return fail(error instanceof Error ? error.message : "Export failed.", 500);
  }
}
