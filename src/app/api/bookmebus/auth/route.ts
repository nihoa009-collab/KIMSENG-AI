import { connection, NextRequest, NextResponse } from "next/server";
import {
  disconnectBookMeBusSession,
  getBookMeBusAuthStatus,
  loginBookMeBus,
  readStoredBookMeBusCredentials,
} from "@/lib/bookmebus-bot";
import {
  NO_STORE_PRIVATE_HEADERS,
  generateDeviceId,
  getDeviceIdFromRequest,
  setDeviceIdCookie,
} from "@/lib/device-session";

export async function GET(request: NextRequest) {
  await connection();
  const deviceId = getDeviceIdFromRequest(request);
  return NextResponse.json(await getBookMeBusAuthStatus(deviceId), {
    headers: NO_STORE_PRIVATE_HEADERS,
  });
}

export async function POST(request: NextRequest) {
  const existingDeviceId = getDeviceIdFromRequest(request);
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
    const stored = await readStoredBookMeBusCredentials(existingDeviceId);
    if (!stored) {
      return NextResponse.json(
        {
          authenticated: false,
          message: "Please enter your BookMeBus username and password.",
          status: await getBookMeBusAuthStatus(existingDeviceId),
        },
        { status: 400, headers: NO_STORE_PRIVATE_HEADERS }
      );
    }
    username = stored.username;
    password = stored.password;
  }

  const deviceId = existingDeviceId ?? generateDeviceId();
  const result = await loginBookMeBus(username, password, rememberCredentials, deviceId);
  const status = await getBookMeBusAuthStatus(deviceId);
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
    await disconnectBookMeBusSession(deviceId);
  }
  return NextResponse.json(
    { disconnected: true, status: await getBookMeBusAuthStatus(deviceId) },
    { headers: NO_STORE_PRIVATE_HEADERS }
  );
}
