import { metric } from "@vercel/functions";
import { NextRequest, NextResponse } from "next/server";
import { updateBookMeBusReservationDescription } from "@/lib/bookmebus-bot";
import { NO_STORE_PRIVATE_HEADERS, getDeviceIdFromRequest } from "@/lib/device-session";

interface DescriptionUpdateBody {
  reservationNumber?: string;
  reservationUrl?: string;
  description?: string;
}

export async function POST(request: NextRequest) {
  let body: DescriptionUpdateBody | null = null;
  try {
    body = (await request.json()) as DescriptionUpdateBody;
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
  const description = typeof body?.description === "string" ? body.description : null;

  if (!reservationNumber && !reservationUrl) {
    return NextResponse.json(
      { ok: false, authenticated: true, message: "Missing reservationNumber or reservationUrl." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }

  if (description === null) {
    return NextResponse.json(
      { ok: false, authenticated: true, message: "Description must be a string." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }

  if (description.length > 2000) {
    return NextResponse.json(
      { ok: false, authenticated: true, message: "Description is too long (max 2000 characters)." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }

  const deviceId = getDeviceIdFromRequest(request);
  const startedAt = performance.now();

  try {
    const result = await updateBookMeBusReservationDescription({
      reservationNumber,
      reservationUrl,
      description,
      deviceId,
    });
    metric("boarding.description_updated", 1, { outcome: result.ok ? "success" : "error" });
    return NextResponse.json(result, {
      status: result.ok ? 200 : !result.authenticated ? 401 : 400,
      headers: NO_STORE_PRIVATE_HEADERS,
    });
  } catch (error) {
    metric("boarding.description_updated", 1, { outcome: "error" });
    return NextResponse.json(
      {
        ok: false,
        authenticated: true,
        reservationNumber,
        description,
        durationMs: Math.round(performance.now() - startedAt),
        message:
          error instanceof Error ? error.message : "Failed to update BookMeBus description.",
      },
      { status: 500, headers: NO_STORE_PRIVATE_HEADERS }
    );
  } finally {
    metric("boarding.description_update_duration_ms", performance.now() - startedAt);
  }
}
