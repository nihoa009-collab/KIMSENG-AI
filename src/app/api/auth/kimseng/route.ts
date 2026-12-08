import { connection, NextRequest, NextResponse } from "next/server";
import {
  NO_STORE_PRIVATE_HEADERS,
  generateDeviceId,
  getDeviceIdFromRequest,
  setDeviceIdCookie,
} from "@/lib/device-session";
import {
  disconnectKimsengSession,
  getAuthStatus,
  loginWithKimsengCredentials,
  readStoredCredentials,
} from "@/lib/kimseng-bot";

export async function GET(request: NextRequest) {
  await connection();
  const deviceId = getDeviceIdFromRequest(request);
  const status = await getAuthStatus(deviceId);
  return NextResponse.json(status, { headers: NO_STORE_PRIVATE_HEADERS });
}

export async function POST(request: NextRequest) {
  const existingDeviceId = getDeviceIdFromRequest(request);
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
    const stored = await readStoredCredentials(existingDeviceId);
    if (!stored) {
      const status = await getAuthStatus(existingDeviceId);
      return NextResponse.json(
        {
          authenticated: false,
          message: "Please enter your Kimseng Express email and password.",
          status,
        },
        { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
      );
    }
    email = stored.email;
    password = stored.password;
  }

  const deviceId = existingDeviceId ?? generateDeviceId();
  const result = await loginWithKimsengCredentials(email, password, rememberCredentials, deviceId);
  const status = await getAuthStatus(deviceId);
  const response = NextResponse.json(
    { ...result, status },
    { status: result.authenticated ? 200 : 401, headers: NO_STORE_PRIVATE_HEADERS }
  );
  if (result.authenticated) {
    setDeviceIdCookie(response, deviceId, request);
  }
  return response;
}

export async function DELETE(request: NextRequest) {
  const deviceId = getDeviceIdFromRequest(request);
  if (deviceId) {
    await disconnectKimsengSession(deviceId);
  }
  const status = await getAuthStatus(deviceId);
  return NextResponse.json(
    { disconnected: true, status },
    { headers: NO_STORE_PRIVATE_HEADERS }
  );
}
