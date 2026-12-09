import { connection, NextRequest } from "next/server";
import { parseBookMeBusBookings } from "@/lib/bookmebus-parser";
import {
  addBookMeBusBookings,
  clearAllBookMeBusBookings,
  clearCompletedBookMeBusBookings,
  listBookMeBusBookings,
} from "@/lib/bookmebus-store";

export async function GET() {
  await connection();
  const bookings = await listBookMeBusBookings();
  return Response.json({ bookings });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { rawText?: unknown; skipList?: unknown };
    const rawText = typeof body?.rawText === "string" ? body.rawText : "";
    const skipList = Boolean(body?.skipList);

    if (!rawText.trim()) {
      return Response.json(
        { error: "Please paste a booking notification message first." },
        { status: 400 }
      );
    }

    const parsed = parseBookMeBusBookings(rawText);
    if (parsed.length === 0) {
      return Response.json(
        {
          error:
            "Could not detect BookMeBus Ticket fields (Ticket ID / Direction / Departure / Seat Number) or redBus fields (PNR / Phone) from the pasted text.",
        },
        { status: 400 }
      );
    }

    const added = await addBookMeBusBookings(parsed);
    if (skipList) {
      return Response.json({ added }, { status: 201 });
    }
    const bookings = await listBookMeBusBookings();
    return Response.json({ added, bookings }, { status: 201 });
  } catch (error) {
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Failed to parse BookMeBus payload.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const scope = request.nextUrl.searchParams.get("scope");
  if (scope !== "completed" && scope !== "all") {
    return Response.json({ error: "Unsupported delete scope." }, { status: 400 });
  }

  const removed =
    scope === "all"
      ? await clearAllBookMeBusBookings()
      : await clearCompletedBookMeBusBookings();
  const bookings = await listBookMeBusBookings();
  return Response.json({ removed, bookings });
}
