import { connection, NextRequest } from "next/server";
import {
  disconnectBookMeBusSession,
  getBookMeBusAuthStatus,
  loginBookMeBus,
  readStoredBookMeBusCredentials,
} from "@/lib/bookmebus-bot";

export async function GET() {
  await connection();
  return Response.json(await getBookMeBusAuthStatus());
}

export async function POST(request: NextRequest) {
  let username = "";
  let password = "";
  let rememberCredentials = true;

  try {
    const body = (await request.json()) as {
      username?: string;
      password?: string;
      rememberCredentials?: boolean;
    };
    username = typeof body?.username === "string" ? body.username.trim() : "";
    password = typeof body?.password === "string" ? body.password : "";
    if (typeof body?.rememberCredentials === "boolean") {
      rememberCredentials = body.rememberCredentials;
    }
  } catch {
    // Allow fallback
  }

  if (!username || !password) {
    const stored = await readStoredBookMeBusCredentials();
    if (!stored) {
      return Response.json(
        {
          authenticated: false,
          message: "Please enter your BookMeBus username and password.",
          status: await getBookMeBusAuthStatus(),
        },
        { status: 400 }
      );
    }
    username = stored.username;
    password = stored.password;
  }

  const result = await loginBookMeBus(username, password, rememberCredentials);
  const status = await getBookMeBusAuthStatus();
  return Response.json({ ...result, status }, { status: result.authenticated ? 200 : 401 });
}

export async function DELETE() {
  await disconnectBookMeBusSession();
  return Response.json({ disconnected: true, status: await getBookMeBusAuthStatus() });
}
