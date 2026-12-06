import { connection, NextRequest } from "next/server";
import { fetchLiveBookMeBusTransactions } from "@/lib/bookmebus-bot";
import {
  clearBookMeBusTxHistory,
  filterVisibleBookMeBusTransactions,
  getBookMeBusTxClearState,
  restoreBookMeBusTxHistory,
} from "@/lib/bookmebus-store";

async function buildFilteredResponse() {
  const [txResult, clearState] = await Promise.all([
    fetchLiveBookMeBusTransactions(),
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

export async function GET() {
  await connection();
  return Response.json(await buildFilteredResponse());
}

export async function DELETE(request: NextRequest) {
  const action = request.nextUrl.searchParams.get("action");

  if (action === "restore") {
    await restoreBookMeBusTxHistory();
    return Response.json(await buildFilteredResponse());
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
    const txResult = await fetchLiveBookMeBusTransactions();
    reservationNos = txResult.transactions.map((t) => t.reservationNo);
  }

  await clearBookMeBusTxHistory(reservationNos);
  return Response.json(await buildFilteredResponse());
}
