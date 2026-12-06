import { NextRequest } from "next/server";
import { executeKimsengBooking } from "@/lib/kimseng-bot";
import { getBookingById, updateBooking } from "@/lib/store";
import type { ExecutionOptions } from "@/types/booking";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const booking = await getBookingById(id);

  if (!booking) {
    return Response.json({ error: "Booking not found." }, { status: 404 });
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

  await updateBooking(id, {
    status: "processing",
    conflictDetails: undefined,
    statusMessage: options.dryRun
      ? "Checking schedule and seat availability..."
      : "Booking on admin.kimsengexpress.com...",
  });

  const result = await executeKimsengBooking(booking, options);
  const updated = await updateBooking(id, {
    status: result.status,
    statusMessage: result.message,
    matchedScheduleText: result.matchedScheduleText ?? booking.matchedScheduleText,
    durationMs: result.durationMs,
    conflictDetails: result.conflictDetails,
  });

  return Response.json({ booking: updated, result });
}
