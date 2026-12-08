import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";

export const DEVICE_COOKIE_NAME = "ks_device_id";
export const DEVICE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export const NO_STORE_PRIVATE_HEADERS = {
  "Cache-Control": "no-store, private",
  Vary: "Cookie",
} as const;

const DEVICE_ID_REGEX = /^[a-f0-9]{32}$/;

/**
 * Validates that a device identifier is a 32-character lowercase hex string.
 */
export function isValidDeviceId(value: string | null | undefined): value is string {
  return typeof value === "string" && DEVICE_ID_REGEX.test(value);
}

/**
 * Generates an opaque 128-bit hex device identifier.
 */
export function generateDeviceId(): string {
  return crypto.randomBytes(16).toString("hex");
}

function parseCookieFromHeader(headerValue: string | null, cookieName: string): string | null {
  if (!headerValue) return null;
  for (const part of headerValue.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name !== cookieName) continue;
    const rawValue = part.slice(eqIndex + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

/**
 * Reads and validates the device ID cookie from an incoming NextRequest or Request.
 */
export function getDeviceIdFromRequest(request: NextRequest | Request): string | null {
  let raw: string | undefined | null;
  if ("cookies" in request && typeof request.cookies?.get === "function") {
    raw = request.cookies.get(DEVICE_COOKIE_NAME)?.value;
  } else {
    raw = parseCookieFromHeader(request.headers.get("cookie"), DEVICE_COOKIE_NAME);
  }
  return isValidDeviceId(raw) ? raw : null;
}

/**
 * Reads and validates the device ID cookie in a Server Component or Server Function.
 */
export async function getDeviceIdFromServerCookies(): Promise<string | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(DEVICE_COOKIE_NAME)?.value;
  return isValidDeviceId(raw) ? raw : null;
}

/**
 * Determines whether cookies should be marked Secure (HTTPS or Vercel runtime).
 */
export function isSecureRequest(request?: NextRequest | Request): boolean {
  if (process.env.VERCEL === "1") return true;
  if (request?.headers.get("x-forwarded-proto") === "https") return true;
  if (request?.url.startsWith("https:")) return true;
  return false;
}

/**
 * Attaches the opaque HttpOnly device ID cookie to a NextResponse.
 */
export function setDeviceIdCookie(
  response: NextResponse,
  deviceId: string,
  request?: NextRequest | Request
): void {
  response.cookies.set(DEVICE_COOKIE_NAME, deviceId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS,
    secure: isSecureRequest(request),
  });
}
