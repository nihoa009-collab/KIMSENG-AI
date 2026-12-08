import { NextRequest } from "next/server";
import { executeBookMeBusBooking } from "@/lib/bookmebus-bot";
import {
  getBookMeBusBookingById,
  saveBookMeBusBookingUpdate,
} from "@/lib/bookmebus-store";
import { getDeviceIdFromRequest } from "@/lib/device-session";
import type { ExecutionOptions } from "@/types/booking";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const deviceId = getDeviceIdFromRequest(request);
  const booking = await getBookMeBusBookingById(id);

  if (!booking) {
    return Response.json({ error: "BookMeBus booking not found." }, { status: 404 });
  }

  let options: ExecutionOptions = {};
  try {
    const body = (await request.json()) as ExecutionOptions;
    options = {
      dryRun: Boolean(body?.dryRun),
      headless: body?.headless ?? true,
    };
  } catch {
    options = {};
  }

  const result = await executeBookMeBusBooking(booking, options, deviceId);
  const updated = await saveBookMeBusBookingUpdate(booking, {
    status: result.status,
    statusMessage: result.message,
    matchedScheduleText: result.matchedScheduleText ?? booking.matchedScheduleText,
    reservationNumber: result.reservationNumber ?? booking.reservationNumber,
    reservationUrl: result.reservationUrl ?? booking.reservationUrl,
    durationMs: result.durationMs,
  });

  return Response.json({ booking: updated, result });
}
