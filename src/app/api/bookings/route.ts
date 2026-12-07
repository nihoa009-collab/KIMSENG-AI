import { connection, NextRequest } from "next/server";
import { parseTelegramBookings } from "@/lib/parser";
import {
  addBookings,
  clearAllBookings,
  clearCompletedBookings,
  listBookings,
} from "@/lib/store";

export async function GET() {
  await connection();
  const bookings = await listBookings();
  return Response.json({ bookings });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { rawText?: unknown; skipList?: unknown };
    const rawText = typeof body.rawText === "string" ? body.rawText : "";
    const skipList = Boolean(body?.skipList);

    if (!rawText.trim()) {
      return Response.json(
        { error: "Please paste a Telegram booking message first." },
        { status: 400 }
      );
    }

    const parsed = parseTelegramBookings(rawText);
    if (parsed.length === 0) {
      return Response.json(
        {
          error:
            "Could not detect any booking fields. Paste the full Telegram message starting with '--- [NEW BOOKING FROM ...] ---' or '<Origin> to <Destination>'.",
        },
        { status: 400 }
      );
    }

    const added = await addBookings(parsed);
    if (skipList) {
      return Response.json({ added }, { status: 201 });
    }
    const bookings = await listBookings();
    return Response.json({ added, bookings }, { status: 201 });
  } catch (error) {
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Failed to parse booking payload.",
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
    scope === "all" ? await clearAllBookings() : await clearCompletedBookings();
  const bookings = await listBookings();
  return Response.json({ removed, bookings });
}
