import { connection, NextRequest } from "next/server";
import {
  disconnectKimsengSession,
  getAuthStatus,
  loginWithKimsengCredentials,
  readStoredCredentials,
} from "@/lib/kimseng-bot";

export async function GET() {
  await connection();
  const status = await getAuthStatus();
  return Response.json(status);
}

export async function POST(request: NextRequest) {
  let email = "";
  let password = "";
  let rememberCredentials = true;

  try {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
      rememberCredentials?: boolean;
    };
    email = typeof body?.email === "string" ? body.email.trim() : "";
    password = typeof body?.password === "string" ? body.password : "";
    if (typeof body?.rememberCredentials === "boolean") {
      rememberCredentials = body.rememberCredentials;
    }
  } catch {
    // Allow empty body fallback to stored/env credentials
  }

  if (!email || !password) {
    const stored = await readStoredCredentials();
    if (!stored) {
      const status = await getAuthStatus();
      return Response.json(
        {
          authenticated: false,
          message: "Please enter your Kimseng Express email and password.",
          status,
        },
        { status: 400 }
      );
    }
    email = stored.email;
    password = stored.password;
  }

  const result = await loginWithKimsengCredentials(email, password, rememberCredentials);
  const status = await getAuthStatus();
  return Response.json({ ...result, status }, { status: result.authenticated ? 200 : 401 });
}

export async function DELETE() {
  await disconnectKimsengSession();
  const status = await getAuthStatus();
  return Response.json({ disconnected: true, status });
}
