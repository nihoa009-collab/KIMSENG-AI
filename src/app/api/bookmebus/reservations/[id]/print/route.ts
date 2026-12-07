import { connection } from "next/server";
import { fetchBookMeBusPrintData } from "@/lib/bookmebus-bot";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  await connection();
  const { id } = await context.params;
  const result = await fetchBookMeBusPrintData(decodeURIComponent(id));
  if (!result.ok) {
    return Response.json(result, { status: 400 });
  }
  return Response.json(result);
}
