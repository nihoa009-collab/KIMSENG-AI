import { connection, NextRequest } from "next/server";
import { getDatabaseStorageStats, pruneDatabaseHistory } from "@/lib/db";

export async function GET() {
  await connection();
  const stats = await getDatabaseStorageStats();
  return Response.json({ ok: true, stats });
}

export async function POST(request: NextRequest) {
  await connection();
  let aggressive = false;
  try {
    const body = (await request.json()) as { aggressive?: boolean };
    aggressive = Boolean(body?.aggressive);
  } catch {
    aggressive = false;
  }

  const result = await pruneDatabaseHistory({ force: true, aggressive });
  const stats = result.stats ?? (await getDatabaseStorageStats());
  return Response.json({ ok: true, result, stats });
}
