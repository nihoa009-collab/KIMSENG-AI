import { metric } from "@vercel/functions";
import { connection, NextRequest, NextResponse } from "next/server";
import { NO_STORE_PRIVATE_HEADERS } from "@/lib/device-session";
import {
  getRowsByIds,
  getUnpaidRowsThrough,
  isAgencyStoreAvailable,
  markPaid,
  setDecision,
  undoPayment,
} from "@/lib/agency-report/store";

interface UpdateBody {
  action?: "decision" | "pay" | "unpay";
  ids?: string[];
  charge?: "charge" | "free" | "clear";
  note?: string;
  amountOverride?: number | null | "clear";
  agencyKey?: string;
  paidOn?: string;
  throughDate?: string;
  paymentId?: number;
}

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_PRIVATE_HEADERS });
}

/**
 * POST /api/agency-report/update
 *  { action: "decision", ids, charge?, note?, amountOverride? }
 *  { action: "pay", agencyKey, paidOn, ids? | throughDate? }
 *  { action: "unpay", paymentId }
 */
export async function POST(request: NextRequest) {
  await connection();
  if (!isAgencyStoreAvailable()) return json({ ok: false, error: "Database is not configured." }, 503);
  let body: UpdateBody;
  try {
    body = (await request.json()) as UpdateBody;
  } catch {
    return json({ ok: false, error: "Invalid JSON body." }, 400);
  }

  const action = body.action ?? "unknown";
  try {
    if (body.action === "decision") {
      const ids = Array.isArray(body.ids) ? body.ids.filter((x) => typeof x === "string").slice(0, 2000) : [];
      if (ids.length === 0) return json({ ok: false, error: "No seats selected." }, 400);
      const charge =
        body.charge === "charge" || body.charge === "free" || body.charge === "clear" ? body.charge : undefined;
      const amountOverride =
        body.amountOverride === "clear" || body.amountOverride === null
          ? "clear"
          : typeof body.amountOverride === "number" && Number.isFinite(body.amountOverride) && body.amountOverride >= 0
            ? body.amountOverride
            : undefined;
      const updated = await setDecision({
        ids,
        charge,
        note: typeof body.note === "string" ? body.note : undefined,
        amountOverride,
      });
      metric("agency_report.updated", 1, { action, outcome: "success" });
      return json({ ok: true, updated });
    }

    if (body.action === "pay") {
      const agencyKey = (body.agencyKey ?? "").trim();
      const paidOn = (body.paidOn ?? "").trim();
      if (!agencyKey) return json({ ok: false, error: "Missing agency." }, 400);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return json({ ok: false, error: "Invalid paid date." }, 400);

      let rows;
      if (Array.isArray(body.ids) && body.ids.length > 0) {
        rows = await getRowsByIds(body.ids.filter((x) => typeof x === "string").slice(0, 5000));
      } else if (body.throughDate && /^\d{4}-\d{2}-\d{2}$/.test(body.throughDate)) {
        rows = await getUnpaidRowsThrough(agencyKey, body.throughDate);
      } else {
        return json({ ok: false, error: "Select seats or choose a cut-off date." }, 400);
      }
      const result = await markPaid({ agencyKey, rows, paidOn });
      metric("agency_report.updated", 1, { action, outcome: "success" });
      return json({ ok: true, ...result });
    }

    if (body.action === "unpay") {
      const id = Number(body.paymentId);
      if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: "Invalid payment." }, 400);
      await undoPayment(id);
      metric("agency_report.updated", 1, { action, outcome: "success" });
      return json({ ok: true });
    }

    metric("agency_report.updated", 1, { action, outcome: "error" });
    return json({ ok: false, error: "Unknown action." }, 400);
  } catch (error) {
    metric("agency_report.updated", 1, { action, outcome: "error" });
    return json({ ok: false, error: error instanceof Error ? error.message : "Update failed." }, 500);
  }
}
