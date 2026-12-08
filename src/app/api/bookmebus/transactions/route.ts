import { connection, NextRequest, NextResponse } from "next/server";
import { fetchLiveBookMeBusTransactions } from "@/lib/bookmebus-bot";
import {
  clearBookMeBusTxHistory,
  filterVisibleBookMeBusTransactions,
  getBookMeBusTxClearState,
  restoreBookMeBusTxHistory,
} from "@/lib/bookmebus-store";
import { NO_STORE_PRIVATE_HEADERS, getDeviceIdFromRequest } from "@/lib/device-session";

async function buildFilteredResponse(deviceId: string | null) {
  const [txResult, clearState] = await Promise.all([
    fetchLiveBookMeBusTransactions(deviceId),
    getBookMeBusTxClearState(),
  ]);
  const visible = filterVisibleBookMeBusTransactions(
    txResult.transactions,
    clearState
  );
  return {
    ok: txResult.ok,
    transactions: visible,
    totalCount: txResult.transactions.length,
    hiddenCount: Math.max(0, txResult.transactions.length - visible.length),
    message: txResult.message,
  };
}

export async function GET(request: NextRequest) {
  await connection();
  const deviceId = getDeviceIdFromRequest(request);
  return NextResponse.json(await buildFilteredResponse(deviceId), {
    headers: NO_STORE_PRIVATE_HEADERS,
  });
}

export async function DELETE(request: NextRequest) {
  const deviceId = getDeviceIdFromRequest(request);
  const action = request.nextUrl.searchParams.get("action");

  if (action === "restore") {
    await restoreBookMeBusTxHistory();
    return NextResponse.json(await buildFilteredResponse(deviceId), {
      headers: NO_STORE_PRIVATE_HEADERS,
    });
  }

  let reservationNos: string[] = [];
  try {
    const body = (await request.json()) as { reservationNos?: unknown };
    if (Array.isArray(body?.reservationNos)) {
      reservationNos = body.reservationNos.map((n) => String(n)).filter(Boolean);
    }
  } catch {
    // Allow empty body fallback
  }

  if (reservationNos.length === 0) {
    const txResult = await fetchLiveBookMeBusTransactions(deviceId);
    reservationNos = txResult.transactions.map((t) => t.reservationNo);
  }

  await clearBookMeBusTxHistory(reservationNos);
  return NextResponse.json(await buildFilteredResponse(deviceId), {
    headers: NO_STORE_PRIVATE_HEADERS,
  });
}
