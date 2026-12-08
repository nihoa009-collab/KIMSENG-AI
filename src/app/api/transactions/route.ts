import { connection, NextRequest, NextResponse } from "next/server";
import { NO_STORE_PRIVATE_HEADERS, getDeviceIdFromRequest } from "@/lib/device-session";
import { fetchLiveTransactions } from "@/lib/kimseng-bot";
import {
  clearTransactionHistory,
  filterVisibleTransactions,
  getTransactionClearState,
  restoreTransactionHistory,
} from "@/lib/store";

async function buildFilteredTransactionsResponse(deviceId: string | null) {
  const [txResult, clearState] = await Promise.all([
    fetchLiveTransactions(30, deviceId),
    getTransactionClearState(),
  ]);
  const visible = filterVisibleTransactions(txResult.transactions, clearState);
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
  return NextResponse.json(await buildFilteredTransactionsResponse(deviceId), {
    headers: NO_STORE_PRIVATE_HEADERS,
  });
}

export async function DELETE(request: NextRequest) {
  const deviceId = getDeviceIdFromRequest(request);
  const action = request.nextUrl.searchParams.get("action");

  if (action === "restore") {
    await restoreTransactionHistory();
    return NextResponse.json(await buildFilteredTransactionsResponse(deviceId), {
      headers: NO_STORE_PRIVATE_HEADERS,
    });
  }

  let bookingIds: string[] = [];
  let latestCreatedAt = 0;

  try {
    const body = (await request.json()) as {
      bookingIds?: unknown;
      latestCreatedAt?: unknown;
    };
    if (Array.isArray(body?.bookingIds)) {
      bookingIds = body.bookingIds.map((id) => String(id)).filter(Boolean);
    }
    if (typeof body?.latestCreatedAt === "number") {
      latestCreatedAt = body.latestCreatedAt;
    }
  } catch {
    // Allow empty body fallback
  }

  if (bookingIds.length === 0) {
    const txResult = await fetchLiveTransactions(30, deviceId);
    bookingIds = txResult.transactions.map((t) => t.bookingId);
    latestCreatedAt = txResult.transactions.reduce(
      (max, t) => Math.max(max, t.createdAt),
      0
    );
  }

  await clearTransactionHistory(bookingIds, latestCreatedAt);
  return NextResponse.json(await buildFilteredTransactionsResponse(deviceId), {
    headers: NO_STORE_PRIVATE_HEADERS,
  });
}
