import { metric } from "@vercel/functions";
import { NextRequest, NextResponse } from "next/server";
import { payBookMeBusReservation } from "@/lib/bookmebus-bot";
import { NO_STORE_PRIVATE_HEADERS, getDeviceIdFromRequest } from "@/lib/device-session";

interface PayReservationBody {
  reservationNumber?: string;
  reservationUrl?: string;
}

export async function POST(request: NextRequest) {
  let body: PayReservationBody | null = null;
  try {
    body = (await request.json()) as PayReservationBody;
  } catch {
    return NextResponse.json(
      { ok: false, authenticated: true, message: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }

  const rawNumber = typeof body?.reservationNumber === "string" ? body.reservationNumber : "";
  const reservationNumber = rawNumber.replace(/^R-/i, "").trim();
  const reservationUrl =
    typeof body?.reservationUrl === "string" ? body.reservationUrl.trim() : undefined;

  if (!reservationNumber && !reservationUrl) {
    return NextResponse.json(
      { ok: false, authenticated: true, message: "Missing reservationNumber or reservationUrl." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }

  const deviceId = getDeviceIdFromRequest(request);
  const startedAt = performance.now();

  try {
    const result = await payBookMeBusReservation({
      reservationNumber,
      reservationUrl,
      deviceId,
    });
    metric("boarding.reservation_paid", 1, { outcome: result.ok ? "success" : "error" });
    return NextResponse.json(result, {
      status: result.ok ? 200 : !result.authenticated ? 401 : 400,
      headers: NO_STORE_PRIVATE_HEADERS,
    });
  } catch (error) {
    metric("boarding.reservation_paid", 1, { outcome: "error" });
    return NextResponse.json(
      {
        ok: false,
        authenticated: true,
        reservationNumber,
        durationMs: Math.round(performance.now() - startedAt),
        message:
          error instanceof Error ? error.message : "Failed to confirm payment on BookMeBus.",
      },
      { status: 500, headers: NO_STORE_PRIVATE_HEADERS }
    );
  } finally {
    metric("boarding.reservation_pay_duration_ms", performance.now() - startedAt);
  }
}
