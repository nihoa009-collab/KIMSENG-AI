import { NextRequest } from "next/server";
import {
  deleteBookMeBusBooking,
  updateBookMeBusBooking,
} from "@/lib/bookmebus-store";
import { normalizeDepartureTime } from "@/lib/parser";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      ticketId?: string;
      fromId?: number | null;
      toId?: number | null;
      bookmebusDate?: string;
      departureTime?: string;
      seats?: string[] | string;
      agencyId?: number | null;
      description?: string;
      phoneRaw?: string;
    };

    const seats = Array.isArray(body.seats)
      ? body.seats.map((s) => String(s).trim()).filter(Boolean)
      : typeof body.seats === "string"
        ? body.seats
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    const updated = await updateBookMeBusBooking(id, {
      ticketId: body.ticketId,
      fromId: body.fromId,
      toId: body.toId,
      bookmebusDate: body.bookmebusDate?.trim(),
      departureTime:
        body.departureTime !== undefined
          ? normalizeDepartureTime(body.departureTime)
          : undefined,
      seats,
      agencyId: body.agencyId,
      description: body.description,
      phoneRaw: body.phoneRaw,
    });

    if (!updated) {
      return Response.json({ error: "BookMeBus booking not found." }, { status: 404 });
    }

    return Response.json({ booking: updated });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to update BookMeBus booking.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  const { id } = await context.params;
  const deleted = await deleteBookMeBusBooking(id);
  if (!deleted) {
    return Response.json({ error: "BookMeBus booking not found." }, { status: 404 });
  }
  return Response.json({ deleted: true });
}
