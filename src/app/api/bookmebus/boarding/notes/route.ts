import { connection, NextRequest, NextResponse } from "next/server";
import {
  getBoardingSheetAnnotations,
  isValidSheetKey,
  saveBoardingSheetAnnotations,
} from "@/lib/boarding-store";
import { NO_STORE_PRIVATE_HEADERS } from "@/lib/device-session";
import type { BoardingSheetAnnotations } from "@/types/boarding";

export async function GET(request: NextRequest) {
  await connection();
  const sheetKey = request.nextUrl.searchParams.get("sheetKey")?.trim() ?? "";
  if (!isValidSheetKey(sheetKey)) {
    return NextResponse.json(
      { ok: false, error: "Missing or invalid sheetKey." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }

  const annotations = await getBoardingSheetAnnotations(sheetKey);
  return NextResponse.json(
    { ok: true, annotations },
    { headers: NO_STORE_PRIVATE_HEADERS }
  );
}

export async function PUT(request: NextRequest) {
  let body: Partial<BoardingSheetAnnotations> | null = null;
  try {
    body = (await request.json()) as Partial<BoardingSheetAnnotations>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }

  const sheetKey = typeof body?.sheetKey === "string" ? body.sheetKey.trim() : "";
  if (!isValidSheetKey(sheetKey)) {
    return NextResponse.json(
      { ok: false, error: "Missing or invalid sheetKey." },
      { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }

  try {
    const annotations = await saveBoardingSheetAnnotations(sheetKey, {
      checkedSeats: body?.checkedSeats,
      driverNote: body?.driverNote,
      plateOverride: body?.plateOverride,
      cashOrTripNote: body?.cashOrTripNote,
    });
    return NextResponse.json(
      { ok: true, annotations },
      { headers: NO_STORE_PRIVATE_HEADERS }
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Failed to save boarding notes.",
      },
      { status: 500, headers: NO_STORE_PRIVATE_HEADERS }
    );
  }
}
