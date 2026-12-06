import { NextRequest } from "next/server";
import { normalizeDepartureTime } from "@/lib/parser";
import { deleteBooking, updateBooking } from "@/lib/store";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      fromId?: number | null;
      toId?: number | null;
      kimsengDate?: string;
      departureTime?: string;
      seats?: string[] | string;
    };

    const seats = Array.isArray(body.seats)
      ? body.seats.map((s) => String(s).trim()).filter(Boolean)
      : typeof body.seats === "string"
        ? body.seats
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    const updated = await updateBooking(id, {
      fromId: body.fromId,
      toId: body.toId,
      kimsengDate: body.kimsengDate?.trim(),
      departureTime:
        body.departureTime !== undefined
          ? normalizeDepartureTime(body.departureTime)
          : undefined,
      seats,
    });

    if (!updated) {
      return Response.json({ error: "Booking not found." }, { status: 404 });
    }

    return Response.json({ booking: updated });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Failed to update booking." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const deleted = await deleteBooking(id);
  if (!deleted) {
    return Response.json({ error: "Booking not found." }, { status: 404 });
  }
  return Response.json({ deleted: true });
}
