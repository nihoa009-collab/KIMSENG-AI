import { connection, NextRequest, NextResponse } from "next/server";
import { fetchBookMeBusPrintData } from "@/lib/bookmebus-bot";
import { NO_STORE_PRIVATE_HEADERS, getDeviceIdFromRequest } from "@/lib/device-session";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  await connection();
  const { id } = await context.params;
  const deviceId = getDeviceIdFromRequest(request);
  const result = await fetchBookMeBusPrintData(decodeURIComponent(id), deviceId);
  if (!result.ok) {
    return NextResponse.json(result, { status: 400, headers: NO_STORE_PRIVATE_HEADERS });
  }
  return NextResponse.json(result, { headers: NO_STORE_PRIVATE_HEADERS });
}
