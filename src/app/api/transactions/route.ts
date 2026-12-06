import { connection, NextRequest } from "next/server";
import { fetchLiveTransactions } from "@/lib/kimseng-bot";
import {
  clearTransactionHistory,
  filterVisibleTransactions,
  getTransactionClearState,
  restoreTransactionHistory,
} from "@/lib/store";

async function buildFilteredTransactionsResponse() {
  const [txResult, clearState] = await Promise.all([
    fetchLiveTransactions(30),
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

export async function GET() {
  await connection();
  return Response.json(await buildFilteredTransactionsResponse());
}

export async function DELETE(request: NextRequest) {
  const action = request.nextUrl.searchParams.get("action");

  if (action === "restore") {
    await restoreTransactionHistory();
    return Response.json(await buildFilteredTransactionsResponse());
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
    const txResult = await fetchLiveTransactions(30);
    bookingIds = txResult.transactions.map((t) => t.bookingId);
    latestCreatedAt = txResult.transactions.reduce(
      (max, t) => Math.max(max, t.createdAt),
      0
    );
  }

  await clearTransactionHistory(bookingIds, latestCreatedAt);
  return Response.json(await buildFilteredTransactionsResponse());
}
