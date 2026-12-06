import { NextRequest } from "next/server";
import { executeBookMeBusBooking } from "@/lib/bookmebus-bot";
import {
  getBookMeBusBookingById,
  updateBookMeBusBooking,
} from "@/lib/bookmebus-store";
import type { ExecutionOptions } from "@/types/booking";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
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

  await updateBookMeBusBooking(id, {
    status: "processing",
    statusMessage: options.dryRun
      ? "Checking BookMeBus trip & seats..."
      : booking.isForeignPhone
        ? "Holding seat(s) with 012786000 & updating foreign phone..."
        : "Holding seat(s) on BookMeBus...",
  });

  const result = await executeBookMeBusBooking(booking, options);
  const updated = await updateBookMeBusBooking(id, {
    status: result.status,
    statusMessage: result.message,
    matchedScheduleText: result.matchedScheduleText ?? booking.matchedScheduleText,
    reservationNumber: result.reservationNumber ?? booking.reservationNumber,
    reservationUrl: result.reservationUrl ?? booking.reservationUrl,
    durationMs: result.durationMs,
  });

  return Response.json({ booking: updated, result });
}
