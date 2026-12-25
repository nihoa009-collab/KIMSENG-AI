import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { BrowserContext, Page } from "playwright";
import {
  BOOKMEBUS_BASE_URL,
  BOOKMEBUS_FALLBACK_CAMBODIA_E164,
  BOOKMEBUS_FALLBACK_CAMBODIA_PHONE,
  getBookMeBusLocationName,
} from "@/constants/bookmebus";
import {
  ensureMonthlyBoardingCleanup,
  getBoardingGridSnapshot,
  getCachedRouteTemplateTrips,
  getSavedDayTrips,
  mergeDepartedGridWithSnapshot,
  saveBoardingGridSnapshotIfChanged,
  saveDayTripsIfChanged,
  saveRouteTemplateTrips,
} from "@/lib/boarding-store";
import {
  buildBookMeBusSellTicketsUrl,
  buildBookMeBusSellTicketsUrlFromLiveRow,
  classifyPhone,
} from "@/lib/bookmebus-parser";
import {
  deleteAppState,
  getAppState,
  getCurrentPhnomPenhIsoDate,
  getCurrentPhnomPenhMinutes,
  getCurrentPhnomPenhYearMonth,
  isDatabaseConfigured,
  setAppState,
} from "@/lib/db";
import { isValidDeviceId } from "@/lib/device-session";
import { extractDriverPrintInfo, type BookMeBusPrintData } from "@/lib/driver-print";
import { normalizeDepartureTime } from "@/lib/parser";
import type { BookingStatus, ExecutionOptions } from "@/types/booking";
import type {
  BookMeBusAuthStatus,
  BookMeBusQueueItem,
  LiveBookMeBusTransaction,
} from "@/types/bookmebus";
import type {
  BoardingGridResponse,
  BoardingSeatData,
  BoardingSeatStatus,
  BoardingTripOption,
} from "@/types/boarding";

const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const AUTH_DIR = path.join(BASE_RUNTIME_DIR, ".playwright-auth");
const ENV_SCOPE_KEY = "__env__";
const MAX_SESSION_CACHE_ENTRIES = 200;

function resolveDeviceScope(deviceId?: string | null): string | null {
  return isValidDeviceId(deviceId) ? deviceId : null;
}

function dbSessionKey(deviceId: string): string {
  return `bookmebus_session:${deviceId}`;
}

function dbCredentialsKey(deviceId: string): string {
  return `bookmebus_credentials:${deviceId}`;
}

function deviceAuthDir(deviceId: string): string {
  return path.join(AUTH_DIR, "devices", deviceId);
}

function deviceSessionPath(deviceId: string): string {
  return path.join(deviceAuthDir(deviceId), "bookmebus-session.json");
}

function deviceCredentialsPath(deviceId: string): string {
  return path.join(deviceAuthDir(deviceId), "bookmebus-credentials.json");
}

function deviceUserDataDir(scopeKey: string): string {
  return path.join(AUTH_DIR, "devices", scopeKey, "bookmebus-user-data");
}

interface BookMeBusSessionData {
  cookies: Record<string, string>;
  csrfToken: string;
  username: string;
  savedAt: string;
}

interface WarmBmbBrowser {
  context: BrowserContext;
  page: Page;
  scopeKey: string;
}

const BMB_SESSION_CACHE_TTL_MS = 60_000;

const globalForBmb = globalThis as typeof globalThis & {
  __bmbLockMap?: Map<string, Promise<unknown>>;
  __bmbWarmBrowser?: WarmBmbBrowser;
  __bmbSessionCacheMap?: Map<string, { session: BookMeBusSessionData; fetchedAt: number }>;
};

function isAuthRedirectOrDenied(res: Response): boolean {
  const loc = res.headers.get("location") ?? "";
  return (
    (res.status >= 300 && res.status < 400 && loc.includes("/sessions/new")) ||
    res.status === 401 ||
    res.status === 403
  );
}

function runExclusive<T>(scopeKey: string, task: () => Promise<T>): Promise<T> {
  if (!globalForBmb.__bmbLockMap) {
    globalForBmb.__bmbLockMap = new Map();
  }
  const lockMap = globalForBmb.__bmbLockMap;
  const current = lockMap.get(scopeKey) ?? Promise.resolve();
  const next = current.then(task, task);
  const tracked = next.then(
    () => undefined,
    () => undefined
  );
  lockMap.set(scopeKey, tracked);
  void tracked.finally(() => {
    if (lockMap.get(scopeKey) === tracked) {
      lockMap.delete(scopeKey);
    }
  });
  return next;
}

function getCachedSession(scopeKey: string): BookMeBusSessionData | null {
  const cacheMap = globalForBmb.__bmbSessionCacheMap;
  if (!cacheMap) return null;
  const cached = cacheMap.get(scopeKey);
  if (!cached) return null;
  if (Date.now() - cached.fetchedAt >= BMB_SESSION_CACHE_TTL_MS) {
    cacheMap.delete(scopeKey);
    return null;
  }
  return cached.session;
}

function setCachedSession(scopeKey: string, session: BookMeBusSessionData): void {
  if (!globalForBmb.__bmbSessionCacheMap) {
    globalForBmb.__bmbSessionCacheMap = new Map();
  }
  const cacheMap = globalForBmb.__bmbSessionCacheMap;
  if (!cacheMap.has(scopeKey) && cacheMap.size >= MAX_SESSION_CACHE_ENTRIES) {
    const oldestKey = cacheMap.keys().next().value;
    if (oldestKey !== undefined) {
      cacheMap.delete(oldestKey);
    }
  }
  cacheMap.set(scopeKey, { session, fetchedAt: Date.now() });
}

function clearCachedSession(scopeKey: string): void {
  globalForBmb.__bmbSessionCacheMap?.delete(scopeKey);
}

function parseSetCookies(res: Response): Record<string, string> {
  const getSetCookie = (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  const raw = typeof getSetCookie === "function" ? getSetCookie.call(res.headers) : [];
  const jar: Record<string, string> = {};
  for (const line of raw) {
    const first = line.split(";")[0];
    const eq = first.indexOf("=");
    if (eq > 0) {
      jar[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
    }
  }
  return jar;
}

function mergeCookies(jar: Record<string, string>, res: Response): Record<string, string> {
  return { ...jar, ...parseSetCookies(res) };
}

function cookieHeader(jar: Record<string, string>): string {
  return Object.entries(jar)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripHtml(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function extractCsrfFromHtml(html: string): string {
  const m1 = html.match(/name="authenticity_token"\s+value="([^"]+)"/i);
  if (m1?.[1]) return decodeHtmlEntities(m1[1]);
  const m2 = html.match(/name="csrf-token"\s+content="([^"]+)"/i);
  if (m2?.[1]) return decodeHtmlEntities(m2[1]);
  const m3 = html.match(/content="([^"]+)"\s+name="csrf-token"/i);
  return m3?.[1] ? decodeHtmlEntities(m3[1]) : "";
}

async function saveSession(
  session: BookMeBusSessionData,
  deviceId?: string | null
): Promise<void> {
  const validDeviceId = resolveDeviceScope(deviceId);
  const scopeKey = validDeviceId ?? ENV_SCOPE_KEY;
  setCachedSession(scopeKey, session);
  if (!validDeviceId) return;

  if (isDatabaseConfigured()) {
    await setAppState(dbSessionKey(validDeviceId), session);
    return;
  }
  await fs.mkdir(deviceAuthDir(validDeviceId), { recursive: true });
  await fs.writeFile(
    deviceSessionPath(validDeviceId),
    JSON.stringify(session, null, 2),
    "utf8"
  );
}

function sanitizeBmbSession(
  parsed: Partial<BookMeBusSessionData> | null
): BookMeBusSessionData | null {
  if (parsed?.cookies && Object.keys(parsed.cookies).length > 0) {
    return {
      cookies: parsed.cookies,
      csrfToken: parsed.csrfToken ?? "",
      username: parsed.username ?? "",
      savedAt: parsed.savedAt ?? "",
    };
  }
  return null;
}

async function readSession(deviceId?: string | null): Promise<BookMeBusSessionData | null> {
  const validDeviceId = resolveDeviceScope(deviceId);
  const scopeKey = validDeviceId ?? ENV_SCOPE_KEY;
  const cached = getCachedSession(scopeKey);
  if (cached) {
    return cached;
  }

  if (!validDeviceId) {
    return null;
  }

  let session: BookMeBusSessionData | null = null;
  if (isDatabaseConfigured()) {
    try {
      const parsed = await getAppState<Partial<BookMeBusSessionData>>(
        dbSessionKey(validDeviceId)
      );
      session = sanitizeBmbSession(parsed);
    } catch {
      return null;
    }
  } else {
    try {
      const raw = await fs.readFile(deviceSessionPath(validDeviceId), "utf8");
      session = sanitizeBmbSession(JSON.parse(raw) as Partial<BookMeBusSessionData>);
    } catch {
      return null;
    }
  }

  if (session) {
    setCachedSession(scopeKey, session);
  }
  return session;
}

async function readSavedBookMeBusCredentialsOnly(deviceId?: string | null): Promise<{
  username: string;
  password: string;
} | null> {
  const validDeviceId = resolveDeviceScope(deviceId);
  if (!validDeviceId) return null;

  if (isDatabaseConfigured()) {
    try {
      const parsed = await getAppState<{ username?: string; password?: string }>(
        dbCredentialsKey(validDeviceId)
      );
      if (parsed?.username?.trim() && parsed.password) {
        return { username: parsed.username.trim(), password: parsed.password };
      }
    } catch {
      return null;
    }
    return null;
  }

  try {
    const raw = await fs.readFile(deviceCredentialsPath(validDeviceId), "utf8");
    const parsed = JSON.parse(raw) as { username?: string; password?: string };
    if (parsed.username?.trim() && parsed.password) {
      return { username: parsed.username.trim(), password: parsed.password };
    }
  } catch {
    return null;
  }
  return null;
}

export async function readStoredBookMeBusCredentials(deviceId?: string | null): Promise<{
  username: string;
  password: string;
} | null> {
  const saved = await readSavedBookMeBusCredentialsOnly(deviceId);
  if (saved) return saved;

  const envUser = process.env.BOOKMEBUS_USERNAME?.trim();
  const envPass = process.env.BOOKMEBUS_PASSWORD?.trim();
  if (envUser && envPass) {
    return { username: envUser, password: envPass };
  }
  return null;
}

async function authenticateViaHttp(
  username: string,
  password: string,
  deviceId?: string | null
): Promise<{ ok: true; session: BookMeBusSessionData } | { ok: false; message: string }> {
  try {
    const loginPageRes = await fetch(`${BOOKMEBUS_BASE_URL}/en/admin/sessions/new`, {
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
    let jar = parseSetCookies(loginPageRes);
    const loginHtml = await loginPageRes.text();
    const token = extractCsrfFromHtml(loginHtml);

    const form = new URLSearchParams({
      utf8: "✓",
      authenticity_token: token,
      "service_session[username]": username.trim(),
      "service_session[password]": password,
      commit: "Login",
    });

    const postRes = await fetch(`${BOOKMEBUS_BASE_URL}/en/admin/sessions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: cookieHeader(jar),
        Referer: `${BOOKMEBUS_BASE_URL}/en/admin/sessions/new`,
      },
      body: form.toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
    jar = mergeCookies(jar, postRes);

    const location = postRes.headers.get("location") ?? "";
    const redirectedToSell =
      postRes.status >= 300 &&
      postRes.status < 400 &&
      !location.includes("/sessions/new");

    if (!redirectedToSell) {
      return {
        ok: false,
        message: "Invalid username or password on kimsengexpress.bookmebus.com.",
      };
    }

    const sellRes = await fetch(`${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?cur_code=usd`, {
      headers: { Cookie: cookieHeader(jar) },
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
    jar = mergeCookies(jar, sellRes);
    const sellHtml = await sellRes.text();
    if (sellRes.status >= 300 && (sellRes.headers.get("location") ?? "").includes("/sessions/new")) {
      return {
        ok: false,
        message: "BookMeBus session could not be established.",
      };
    }

    const csrfToken = extractCsrfFromHtml(sellHtml);
    const session: BookMeBusSessionData = {
      cookies: jar,
      csrfToken,
      username: username.trim(),
      savedAt: new Date().toISOString(),
    };
    await saveSession(session, deviceId);
    return { ok: true, session };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? `BookMeBus login failed: ${error.message}`
          : "BookMeBus login failed.",
    };
  }
}

async function ensureSession(deviceId?: string | null): Promise<
  { ok: true; session: BookMeBusSessionData } | { ok: false; message: string }
> {
  const existing = await readSession(deviceId);
  if (existing) {
    return { ok: true, session: existing };
  }
  const creds = await readStoredBookMeBusCredentials(deviceId);
  if (!creds) {
    return {
      ok: false,
      message: "Not logged into BookMeBus. Click 'Login / Connect BookMeBus' first.",
    };
  }
  return authenticateViaHttp(creds.username, creds.password, deviceId);
}

async function refreshSessionOrRelogin(
  session: BookMeBusSessionData,
  deviceId?: string | null
): Promise<{ ok: true; session: BookMeBusSessionData } | { ok: false; message: string }> {
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;
  const sellRes = await fetch(`${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?cur_code=usd`, {
    headers: { Cookie: cookieHeader(session.cookies) },
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
  const loc = sellRes.headers.get("location") ?? "";
  if (sellRes.status === 200) {
    const html = await sellRes.text();
    const csrfToken = extractCsrfFromHtml(html) || session.csrfToken;
    const next: BookMeBusSessionData = {
      ...session,
      cookies: mergeCookies(session.cookies, sellRes),
      csrfToken,
    };
    await saveSession(next, deviceId);
    return { ok: true, session: next };
  }

  if (loc.includes("/sessions/new")) {
    clearCachedSession(scopeKey);
    const creds = await readStoredBookMeBusCredentials(deviceId);
    if (!creds) {
      return {
        ok: false,
        message: "BookMeBus session expired. Please log in again.",
      };
    }
    return authenticateViaHttp(creds.username, creds.password, deviceId);
  }

  return { ok: true, session };
}

export async function getBookMeBusAuthStatus(
  deviceId?: string | null
): Promise<BookMeBusAuthStatus> {
  const hasEnvCredentials = Boolean(
    process.env.BOOKMEBUS_USERNAME?.trim() && process.env.BOOKMEBUS_PASSWORD?.trim()
  );

  const validDeviceId = resolveDeviceScope(deviceId);
  if (!validDeviceId) {
    return {
      hasSavedSession: false,
      lastAuthenticatedAt: null,
      usernameHint: null,
      hasSavedCredentials: false,
      hasEnvCredentials,
    };
  }

  const [savedCreds, sess] = await Promise.all([
    readSavedBookMeBusCredentialsOnly(validDeviceId),
    readSession(validDeviceId),
  ]);
  const hasSavedCredentials = Boolean(savedCreds);
  const credUsernameHint = savedCreds?.username ?? null;

  return {
    hasSavedSession: Boolean(sess),
    lastAuthenticatedAt: sess?.savedAt ?? null,
    usernameHint: sess?.username || credUsernameHint,
    hasSavedCredentials,
    hasEnvCredentials,
  };
}

export async function loginBookMeBus(
  username: string,
  password: string,
  rememberCredentials = true,
  deviceId?: string | null
): Promise<{ authenticated: boolean; message: string }> {
  if (!username.trim() || !password) {
    return {
      authenticated: false,
      message: "Please enter both username and password.",
    };
  }

  const validDeviceId = resolveDeviceScope(deviceId);
  if (!validDeviceId) {
    return {
      authenticated: false,
      message: "Missing or invalid device session identifier.",
    };
  }

  return runExclusive(validDeviceId, async () => {
    if (globalForBmb.__bmbWarmBrowser?.scopeKey === validDeviceId) {
      const ctx = globalForBmb.__bmbWarmBrowser.context;
      globalForBmb.__bmbWarmBrowser = undefined;
      await ctx.close().catch(() => undefined);
    }

    const res = await authenticateViaHttp(username, password, validDeviceId);
    if (!res.ok) {
      return { authenticated: false, message: res.message };
    }

    if (isDatabaseConfigured()) {
      if (rememberCredentials) {
        await setAppState(dbCredentialsKey(validDeviceId), {
          username: username.trim(),
          password,
        });
      } else {
        await deleteAppState(dbCredentialsKey(validDeviceId)).catch(() => undefined);
      }
    } else if (rememberCredentials) {
      await fs.mkdir(deviceAuthDir(validDeviceId), { recursive: true });
      await fs.writeFile(
        deviceCredentialsPath(validDeviceId),
        JSON.stringify({ username: username.trim(), password }, null, 2),
        "utf8"
      );
    } else {
      await fs.rm(deviceCredentialsPath(validDeviceId), { force: true }).catch(() => undefined);
    }

    return {
      authenticated: true,
      message: `Connected to BookMeBus as ${username.trim()}.`,
    };
  });
}

export async function disconnectBookMeBusSession(deviceId?: string | null): Promise<void> {
  const validDeviceId = resolveDeviceScope(deviceId);
  if (!validDeviceId) return;

  clearCachedSession(validDeviceId);
  return runExclusive(validDeviceId, async () => {
    if (globalForBmb.__bmbWarmBrowser?.scopeKey === validDeviceId) {
      const ctx = globalForBmb.__bmbWarmBrowser.context;
      globalForBmb.__bmbWarmBrowser = undefined;
      await ctx.close().catch(() => undefined);
    }
    if (isDatabaseConfigured()) {
      await Promise.all([
        deleteAppState(dbSessionKey(validDeviceId)).catch(() => undefined),
        deleteAppState(dbCredentialsKey(validDeviceId)).catch(() => undefined),
      ]);
    }
    await fs.rm(deviceSessionPath(validDeviceId), { force: true }).catch(() => undefined);
    await fs.rm(deviceCredentialsPath(validDeviceId), { force: true }).catch(() => undefined);
    await fs
      .rm(deviceUserDataDir(validDeviceId), { recursive: true, force: true })
      .catch(() => undefined);
  });
}

interface BmbStopTime {
  id: number;
  stop_id: number;
  departure_time?: number;
  stop?: { id?: number; name?: string };
}

interface BmbTripResult {
  id: string | number;
  attributes?: {
    trip_id?: number;
    service_available?: boolean;
    departure_over?: boolean;
    is_able_to_hold?: boolean;
    departure_time?: string | number;
    from_stop_id?: number;
    to_stop_id?: number;
    local_price?: number;
    non_local_price?: number;
    vehicle_type?: { name?: string };
    stop_times?: BmbStopTime[];
  };
}

interface BmbSeatCell {
  label?: string;
  layer?: string;
  seat_type?: number;
  status?: number;
  position?: unknown;
  partially_available?: unknown;
  gender?: string | null;
  nationality?: string | null;
  fare?: number;
}

interface BmbSeatLayoutStopTime {
  id: number;
  is_last_stop?: boolean | null;
  stop?: { id?: number; name?: string };
  layouts?: Record<string, Array<Array<BmbSeatCell | null>>>;
}

interface BmbSeatLayoutResponse {
  attributes?: {
    stop_times?: BmbSeatLayoutStopTime[];
    layouts?: Record<string, Record<string, Array<Array<BmbBoardingRawCell | null>>>>;
  };
}

function normalizeComparablePhone(raw: string): string {
  return raw.trim().replace(/[^\d+]/g, "");
}

function phonesMatch(a: string, b: string): boolean {
  const normA = normalizeComparablePhone(a);
  const normB = normalizeComparablePhone(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  return normA.replace(/\D+/g, "") === normB.replace(/\D+/g, "");
}

function extractRichSeatsByLabel(
  stopLayouts?: Record<string, Array<Array<BmbBoardingRawCell | null>>>
): Map<string, BmbBoardingRawCell> {
  const map = new Map<string, BmbBoardingRawCell>();
  if (!stopLayouts) return map;
  for (const rows of Object.values(stopLayouts)) {
    for (const row of rows) {
      for (const cell of row) {
        if (cell && cell.label) {
          map.set(cell.label.trim(), cell);
        }
      }
    }
  }
  return map;
}

function getOriginRichSeatMap(
  fromStopId: number,
  topLayouts?: Record<string, Record<string, Array<Array<BmbBoardingRawCell | null>>>>
): Map<string, BmbBoardingRawCell> {
  if (!topLayouts) return new Map();
  const keys = Object.keys(topLayouts);
  if (keys.length === 0) return new Map();
  const stopLayouts = topLayouts[String(fromStopId)] ?? topLayouts[keys[0]];
  return extractRichSeatsByLabel(stopLayouts);
}

function formatOccupiedSeatHolder(cell?: BmbBoardingRawCell | null): string {
  if (!cell) return "";
  const resDigits = String(cell.reservation_number ?? "").trim().replace(/^R-/i, "");
  const resLabel = resDigits ? `R-${resDigits}` : "";
  const desc = String(cell.reservation_description ?? "").trim();
  const agency = String(cell.reservation_agency_name ?? "").trim();
  const details = [resLabel, desc || agency].filter(Boolean).join(" • ");
  return details ? ` (${details})` : "";
}

function findMatchingHeldReservationOnSeats(params: {
  item: BookMeBusQueueItem;
  fromStopId: number;
  topLayouts?: Record<string, Record<string, Array<Array<BmbBoardingRawCell | null>>>>;
}): { obfuscatedId: string; reservationNumber: string; existingPhone: string } | null {
  const { item, fromStopId, topLayouts } = params;
  if (item.seats.length === 0) return null;
  const richMap = getOriginRichSeatMap(fromStopId, topLayouts);
  if (richMap.size === 0) return null;

  const matchedCells: BmbBoardingRawCell[] = [];
  for (const rawSeat of item.seats) {
    const cell = richMap.get(rawSeat.trim());
    if (!cell || Number(cell.status ?? 0) === 0) {
      return null;
    }
    matchedCells.push(cell);
  }

  const getReservationKey = (cell: BmbBoardingRawCell): string => {
    const token = String(cell.reservation_token ?? "").trim();
    if (token) return `tok:${token}`;
    const num = String(cell.reservation_number ?? "").trim().replace(/^R-/i, "");
    if (num) return `num:${num}`;
    return "";
  };

  const firstKey = getReservationKey(matchedCells[0]);
  if (!firstKey) return null;
  if (!matchedCells.every((cell) => getReservationKey(cell) === firstKey)) {
    return null;
  }

  const primary = matchedCells[0];
  const cellDesc = String(primary.reservation_description ?? "").trim();
  const cellDescLower = cellDesc.toLowerCase();
  const itemTicketId = item.ticketId.trim().toLowerCase();
  const itemDesc = item.description.trim().toLowerCase();
  const itemAgency = item.agencyName.trim().toLowerCase();
  const cellAgency = String(primary.reservation_agency_name ?? "").trim().toLowerCase();
  const cellStatus = String(primary.reservation_status ?? "").trim().toLowerCase();
  const cellPhoneDigits = String(primary.contact_phone ?? "").replace(/\D+/g, "");
  const fallbackDigits = BOOKMEBUS_FALLBACK_CAMBODIA_PHONE.slice(1);

  const matchesTicketId = itemTicketId.length >= 4 && cellDescLower.includes(itemTicketId);
  const matchesExactDesc = itemDesc.length > 0 && cellDescLower === itemDesc;
  const matchesFallbackAgencyHold =
    itemAgency.length > 0 &&
    cellAgency === itemAgency &&
    (cellStatus.includes("hold") || Number(primary.status ?? 0) === 2) &&
    cellPhoneDigits.endsWith(fallbackDigits);

  if (!matchesTicketId && !matchesExactDesc && !matchesFallbackAgencyHold) {
    return null;
  }

  const obfuscatedId = String(primary.reservation_token ?? "").trim();
  const reservationNumber = String(primary.reservation_number ?? "").trim().replace(/^R-/i, "");
  const existingPhone = String(primary.contact_phone ?? "").trim();
  return { obfuscatedId, reservationNumber, existingPhone };
}

function extractHeldReservationFromLayout(params: {
  seats: string[];
  fromStopId: number;
  topLayouts?: Record<string, Record<string, Array<Array<BmbBoardingRawCell | null>>>>;
}): { obfuscatedId: string; reservationNumber: string } | null {
  const { seats, fromStopId, topLayouts } = params;
  if (seats.length === 0) return null;
  const richMap = getOriginRichSeatMap(fromStopId, topLayouts);
  if (richMap.size === 0) return null;

  for (const rawSeat of seats) {
    const cell = richMap.get(rawSeat.trim());
    if (!cell || Number(cell.status ?? 0) === 0) continue;
    const obfuscatedId = String(cell.reservation_token ?? "").trim();
    const reservationNumber = String(cell.reservation_number ?? "").trim().replace(/^R-/i, "");
    if (obfuscatedId || reservationNumber) {
      return { obfuscatedId, reservationNumber };
    }
  }
  return null;
}

async function fetchTripSeatLayoutHttp(
  session: BookMeBusSessionData,
  params: { tripId: number; fromStopId: number; toStopId: number; isoDate: string }
): Promise<
  | { ok: true; data: BmbSeatLayoutResponse }
  | { ok: false; authExpired?: boolean; error: string }
> {
  const layoutUrl = `${BOOKMEBUS_BASE_URL}/admin/seat_layouts.json?trip_id=${params.tripId}&from_stop_id=${params.fromStopId}&to_stop_id=${params.toStopId}&on_date=${params.isoDate}&show_all_stops=true`;
  const res = await fetch(layoutUrl, {
    headers: {
      Cookie: cookieHeader(session.cookies),
      Accept: "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "XMLHttpRequest",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });

  if (isAuthRedirectOrDenied(res)) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired." };
  }
  if (!res.ok) {
    return { ok: false, error: `Failed to fetch seat layout (HTTP ${res.status}).` };
  }
  const data = (await res.json()) as BmbSeatLayoutResponse;
  return { ok: true, data };
}

function secondsTo12hTime(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60) % (24 * 60);
  const h24 = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function getTripDepartureTime(trip: BmbTripResult): string {
  const attr = trip.attributes;
  if (!attr) return "";
  if (typeof attr.departure_time === "string" && attr.departure_time.trim()) {
    return normalizeDepartureTime(attr.departure_time);
  }
  if (typeof attr.departure_time === "number") {
    return secondsTo12hTime(attr.departure_time);
  }
  const firstSt = attr.stop_times?.[0];
  if (typeof firstSt?.departure_time === "number") {
    return secondsTo12hTime(firstSt.departure_time);
  }
  return "";
}

function parseReservationsHtml(html: string): LiveBookMeBusTransaction[] {
  const cleanHtml = html.replace(/<!--[\s\S]*?-->/g, "");
  const tbodyMatch = cleanHtml.match(/<tbody>([\s\S]*?)<\/tbody>/i);
  if (!tbodyMatch) return [];

  const rowMatches = tbodyMatch[1].match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
  const results: LiveBookMeBusTransaction[] = [];

  for (const rowHtml of rowMatches) {
    const cells = rowHtml.match(/<td[\s\S]*?<\/td>/gi) ?? [];
    if (cells.length < 12) continue;

    const firstCell = cells[0] ?? "";
    const hrefMatch = firstCell.match(/href="([^"]*\/reservations\/([A-Za-z0-9_-]+)[^"]*)"/i);
    const obfuscatedId = hrefMatch?.[2] ?? "";
    const rawHref = hrefMatch?.[1] ?? "";
    const detailUrl = rawHref.startsWith("http")
      ? rawHref
      : rawHref
        ? `${BOOKMEBUS_BASE_URL}${rawHref}`
        : "";

    const reservationNo = stripHtml(firstCell);
    if (!reservationNo) continue;

    const trip = stripHtml(cells[2] ?? "");
    const depart = stripHtml(cells[3] ?? "");

    results.push({
      obfuscatedId,
      reservationNo: reservationNo.startsWith("R-") ? reservationNo : `R-${reservationNo}`,
      amount: stripHtml(cells[1] ?? ""),
      trip,
      depart,
      seats: stripHtml(cells[4] ?? ""),
      contact: stripHtml(cells[6] ?? ""),
      ticketType: stripHtml(cells[7] ?? ""),
      issuer: stripHtml(cells[8] ?? ""),
      status: stripHtml(cells[10] ?? ""),
      issuedAt: stripHtml(cells[11] ?? ""),
      detailUrl,
      sellTicketsUrl: buildBookMeBusSellTicketsUrlFromLiveRow(trip, depart),
    });
  }

  return results;
}

/**
 * Fetches live BookMeBus reservations from /en/admin/reservations.
 */
export async function fetchLiveBookMeBusTransactions(deviceId?: string | null): Promise<{
  ok: boolean;
  transactions: LiveBookMeBusTransaction[];
  message?: string;
}> {
  const auth = await ensureSession(deviceId);
  if (!auth.ok) {
    return { ok: false, transactions: [], message: auth.message };
  }

  try {
    let activeSession = auth.session;
    let res = await fetch(`${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd`, {
      headers: { Cookie: cookieHeader(activeSession.cookies) },
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });

    if (res.status >= 300 && (res.headers.get("location") ?? "").includes("/sessions/new")) {
      const relogin = await refreshSessionOrRelogin(activeSession, deviceId);
      if (!relogin.ok) {
        return { ok: false, transactions: [], message: relogin.message };
      }
      activeSession = relogin.session;
      res = await fetch(`${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd`, {
        headers: { Cookie: cookieHeader(activeSession.cookies) },
        redirect: "manual",
        signal: AbortSignal.timeout(12000),
      });
    }

    if (!res.ok) {
      return {
        ok: false,
        transactions: [],
        message: `HTTP ${res.status} loading BookMeBus reservations.`,
      };
    }

    const html = await res.text();
    return {
      ok: true,
      transactions: parseReservationsHtml(html),
    };
  } catch (error) {
    return {
      ok: false,
      transactions: [],
      message:
        error instanceof Error ? error.message : "Failed to load BookMeBus reservations.",
    };
  }
}

async function editReservationPhoneHttp(
  session: BookMeBusSessionData,
  obfuscatedId: string,
  newPhone: string,
  options: { dryRun?: boolean } = {}
): Promise<{ ok: boolean; authExpired?: boolean; existingPhone?: string; error?: string }> {
  const editUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}/edit?cur_code=usd`;
  const editRes = await fetch(editUrl, {
    headers: { Cookie: cookieHeader(session.cookies) },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });

  if (isAuthRedirectOrDenied(editRes)) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired." };
  }

  if (editRes.status >= 300 && editRes.status < 400) {
    return { ok: false, error: "BookMeBus locked editing for this reservation." };
  }

  if (!editRes.ok) {
    return { ok: false, error: `Failed to load edit page (HTTP ${editRes.status}).` };
  }

  const html = await editRes.text();
  const formMatch = html.match(/<form[^>]*name="save-edit-reservation"[\s\S]*?<\/form>/i);
  if (!formMatch) {
    return { ok: false, error: "Could not locate save-edit-reservation form." };
  }
  const formHtml = formMatch[0];

  const getInputValFrom = (source: string, name: string): string => {
    const r1 = new RegExp(`name="${name}"[^>]*value="([^"]*)"`, "i");
    const r2 = new RegExp(`value="([^"]*)"[^>]*name="${name}"`, "i");
    const m = source.match(r1) || source.match(r2);
    return m?.[1] ? decodeHtmlEntities(m[1]) : "";
  };

  const getTextareaValFrom = (source: string, name: string): string => {
    const r = new RegExp(`<textarea[^>]*name="${name}"[^>]*>([\\s\\S]*?)<\\/textarea>`, "i");
    const m = source.match(r);
    return m?.[1] ? decodeHtmlEntities(m[1]) : "";
  };

  const existingPhone = getInputValFrom(formHtml, "contact_phone").trim();
  if (options.dryRun) {
    return { ok: true, existingPhone };
  }

  const isPickupChecked =
    /name="is_request_pickup"[^>]*checked/i.test(formHtml) ||
    /checked[^>]*name="is_request_pickup"/i.test(formHtml);

  const actionMatch = formHtml.match(/action="([^"]+)"/i);
  const actionPath = actionMatch?.[1]
    ? decodeHtmlEntities(actionMatch[1])
    : `/en/admin/reservations/${obfuscatedId}?cur_code=usd`;
  const postUrl = actionPath.startsWith("http")
    ? actionPath
    : `${BOOKMEBUS_BASE_URL}${actionPath}`;

  const payload = new URLSearchParams({
    utf8: getInputValFrom(formHtml, "utf8") || "✓",
    _method: getInputValFrom(formHtml, "_method") || "put",
    authenticity_token:
      getInputValFrom(formHtml, "authenticity_token") || extractCsrfFromHtml(html),
    contact_phone: newPhone,
    secondary_contact_phone: getInputValFrom(formHtml, "secondary_contact_phone"),
    contact_email: getInputValFrom(formHtml, "contact_email"),
    description: getTextareaValFrom(formHtml, "description"),
    pickup_address: getInputValFrom(formHtml, "pickup_address"),
    pickup_note: getTextareaValFrom(formHtml, "pickup_note"),
    departure_time: getInputValFrom(formHtml, "departure_time"),
  });
  if (isPickupChecked) {
    payload.set("is_request_pickup", "true");
  }

  const activeCookies = mergeCookies(session.cookies, editRes);
  const updateRes = await fetch(postUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookieHeader(activeCookies),
      Referer: editUrl,
    },
    body: payload.toString(),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });

  if (isAuthRedirectOrDenied(updateRes)) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired while saving." };
  }

  if (updateRes.status >= 400) {
    return { ok: false, error: `Update phone failed (HTTP ${updateRes.status}).` };
  }

  if (updateRes.status === 200) {
    const responseHtml = await updateRes.text().catch(() => "");
    const returnedForm = responseHtml.match(/<form[^>]*name="save-edit-reservation"[\s\S]*?<\/form>/i)?.[0];
    if (returnedForm) {
      const returnedPhone = getInputValFrom(returnedForm, "contact_phone").trim();
      if (!phonesMatch(returnedPhone, newPhone)) {
        const alertMatch = responseHtml.match(
          /<div[^>]*class="[^"]*alert-(?:danger|error|warning)[^"]*"[^>]*>([\s\S]*?)<\/div>/i
        );
        const alertText = alertMatch?.[1] ? stripHtml(alertMatch[1]).slice(0, 180) : "";
        return {
          ok: false,
          existingPhone,
          error:
            alertText ||
            `BookMeBus rejected phone update (phone remained "${returnedPhone || existingPhone || "empty"}").`,
        };
      }
      return { ok: true, existingPhone };
    }
  }

  // Verify persistence directly via GET /edit so we never report success if BookMeBus silently ignored the phone change
  const verifyRes = await fetch(editUrl, {
    headers: { Cookie: cookieHeader(mergeCookies(activeCookies, updateRes)) },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });

  if (isAuthRedirectOrDenied(verifyRes)) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired while verifying saved phone." };
  }

  if (verifyRes.ok) {
    const verifyHtml = await verifyRes.text().catch(() => "");
    const verifyForm = verifyHtml.match(/<form[^>]*name="save-edit-reservation"[\s\S]*?<\/form>/i)?.[0];
    if (verifyForm) {
      const savedPhone = getInputValFrom(verifyForm, "contact_phone").trim();
      if (!phonesMatch(savedPhone, newPhone)) {
        return {
          ok: false,
          existingPhone,
          error: `BookMeBus did not save the updated phone number (still ${savedPhone || "empty"}).`,
        };
      }
    }
  }

  return { ok: true, existingPhone };
}

async function updatePhoneWithRetryAndVerify(params: {
  session: BookMeBusSessionData;
  scopeKey: string;
  deviceId?: string | null;
  obfuscatedId: string;
  targetPhone: string;
  dryRun?: boolean;
}): Promise<{
  ok: boolean;
  session: BookMeBusSessionData;
  existingPhone?: string;
  error?: string;
}> {
  let activeSession = params.session;
  let editResult = await editReservationPhoneHttp(
    activeSession,
    params.obfuscatedId,
    params.targetPhone,
    { dryRun: params.dryRun }
  );
  if (!editResult.ok && editResult.authExpired) {
    clearCachedSession(params.scopeKey);
    const refreshed = await refreshSessionOrRelogin(activeSession, params.deviceId);
    if (!refreshed.ok) {
      return { ok: false, session: activeSession, error: refreshed.message };
    }
    activeSession = refreshed.session;
    editResult = await editReservationPhoneHttp(
      activeSession,
      params.obfuscatedId,
      params.targetPhone,
      { dryRun: params.dryRun }
    );
  }
  return {
    ok: editResult.ok,
    session: activeSession,
    existingPhone: editResult.existingPhone,
    error: editResult.error,
  };
}

async function editReservationDescriptionHttp(
  session: BookMeBusSessionData,
  obfuscatedId: string,
  newDescription: string
): Promise<{
  ok: boolean;
  authExpired?: boolean;
  notFound?: boolean;
  lockedByBookMeBus?: boolean;
  error?: string;
}> {
  const editUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${encodeURIComponent(
    obfuscatedId
  )}/edit?cur_code=usd`;
  const editRes = await fetch(editUrl, {
    headers: { Cookie: cookieHeader(session.cookies) },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });

  if (isAuthRedirectOrDenied(editRes)) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired." };
  }

  if (editRes.status >= 300 && editRes.status < 400) {
    return {
      ok: false,
      lockedByBookMeBus: true,
      error: "BookMeBus locked editing for this reservation.",
    };
  }

  if (editRes.status === 404) {
    return {
      ok: false,
      notFound: true,
      error: "BookMeBus reservation edit page was not found.",
    };
  }

  if (!editRes.ok) {
    return { ok: false, error: `Failed to load edit page (HTTP ${editRes.status}).` };
  }

  const html = await editRes.text();
  const formMatch = html.match(/<form[^>]*name="save-edit-reservation"[\s\S]*?<\/form>/i);
  if (!formMatch) {
    return {
      ok: false,
      notFound: true,
      error: "Could not locate save-edit-reservation form.",
    };
  }
  const formHtml = formMatch[0];

  const getInputVal = (name: string): string => {
    const r1 = new RegExp(`name="${name}"[^>]*value="([^"]*)"`, "i");
    const r2 = new RegExp(`value="([^"]*)"[^>]*name="${name}"`, "i");
    const m = formHtml.match(r1) || formHtml.match(r2);
    return m?.[1] ? decodeHtmlEntities(m[1]) : "";
  };

  const getTextareaVal = (name: string): string => {
    const r = new RegExp(`<textarea[^>]*name="${name}"[^>]*>([\\s\\S]*?)<\\/textarea>`, "i");
    const m = formHtml.match(r);
    return m?.[1] ? decodeHtmlEntities(m[1]) : "";
  };

  const isPickupChecked =
    /name="is_request_pickup"[^>]*checked/i.test(formHtml) ||
    /checked[^>]*name="is_request_pickup"/i.test(formHtml);

  const actionMatch = formHtml.match(/action="([^"]+)"/i);
  const actionPath = actionMatch?.[1]
    ? decodeHtmlEntities(actionMatch[1])
    : `/en/admin/reservations/${encodeURIComponent(obfuscatedId)}?cur_code=usd`;
  const postUrl = actionPath.startsWith("http")
    ? actionPath
    : `${BOOKMEBUS_BASE_URL}${actionPath}`;

  const payload = new URLSearchParams({
    utf8: getInputVal("utf8") || "✓",
    _method: getInputVal("_method") || "put",
    authenticity_token: getInputVal("authenticity_token") || extractCsrfFromHtml(html),
    contact_phone: getInputVal("contact_phone"),
    secondary_contact_phone: getInputVal("secondary_contact_phone"),
    contact_email: getInputVal("contact_email"),
    description: newDescription,
    pickup_address: getInputVal("pickup_address"),
    pickup_note: getTextareaVal("pickup_note"),
    departure_time: getInputVal("departure_time"),
  });
  if (isPickupChecked) {
    payload.set("is_request_pickup", "true");
  }

  const updateRes = await fetch(postUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Cookie: cookieHeader(mergeCookies(session.cookies, editRes)),
      Referer: editUrl,
    },
    body: payload.toString(),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });

  if (isAuthRedirectOrDenied(updateRes)) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired while saving." };
  }

  if (updateRes.status >= 400) {
    return { ok: false, error: `Update description failed (HTTP ${updateRes.status}).` };
  }

  return { ok: true };
}

function extractReservationTokenFromUrl(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/\/reservations\/([A-Za-z0-9_-]{6,})(?:[/?#]|$)/i);
  if (!match?.[1] || /^(new|edit)$/i.test(match[1])) return null;
  return match[1];
}

export interface UpdateReservationDescriptionResult {
  ok: boolean;
  authenticated: boolean;
  lockedByBookMeBus?: boolean;
  reservationNumber: string;
  description: string;
  durationMs: number;
  message: string;
}

export async function updateBookMeBusReservationDescription(params: {
  reservationNumber: string;
  reservationUrl?: string;
  description: string;
  deviceId?: string | null;
}): Promise<UpdateReservationDescriptionResult> {
  const startedAt = Date.now();
  const scopeKey = resolveDeviceScope(params.deviceId) ?? ENV_SCOPE_KEY;
  const pnrDigits = params.reservationNumber.replace(/^R-/i, "").trim();
  const nextDescription = params.description.replace(/\r\n/g, "\n").trim();

  const auth = await ensureSession(params.deviceId);
  if (!auth.ok) {
    return {
      ok: false,
      authenticated: false,
      reservationNumber: pnrDigits,
      description: nextDescription,
      durationMs: Date.now() - startedAt,
      message: auth.message,
    };
  }

  let session = auth.session;
  const candidateToken = extractReservationTokenFromUrl(params.reservationUrl);

  const tryEdit = async (obfuscatedId: string) => {
    let res = await editReservationDescriptionHttp(session, obfuscatedId, nextDescription);
    if (!res.ok && res.authExpired) {
      clearCachedSession(scopeKey);
      const refreshed = await refreshSessionOrRelogin(session, params.deviceId);
      if (!refreshed.ok) {
        return {
          ok: false as const,
          authenticated: false,
          error: refreshed.message,
        };
      }
      session = refreshed.session;
      res = await editReservationDescriptionHttp(session, obfuscatedId, nextDescription);
    }
    return {
      ...res,
      authenticated: !res.authExpired,
    };
  };

  if (candidateToken) {
    const directResult = await tryEdit(candidateToken);
    if (directResult.ok) {
      const durationMs = Date.now() - startedAt;
      return {
        ok: true,
        authenticated: true,
        reservationNumber: pnrDigits,
        description: nextDescription,
        durationMs,
        message: `Updated description for #${pnrDigits || candidateToken} in ${(
          durationMs / 1000
        ).toFixed(2)}s.`,
      };
    }
    if (!directResult.authenticated) {
      return {
        ok: false,
        authenticated: false,
        reservationNumber: pnrDigits,
        description: nextDescription,
        durationMs: Date.now() - startedAt,
        message: directResult.error || "BookMeBus session expired.",
      };
    }
    if (!directResult.notFound || !pnrDigits) {
      return {
        ok: false,
        authenticated: true,
        ...(directResult.lockedByBookMeBus ? { lockedByBookMeBus: true } : {}),
        reservationNumber: pnrDigits,
        description: nextDescription,
        durationMs: Date.now() - startedAt,
        message: directResult.error || "Failed to update reservation description.",
      };
    }
  }

  if (!pnrDigits) {
    return {
      ok: false,
      authenticated: true,
      reservationNumber: "",
      description: nextDescription,
      durationMs: Date.now() - startedAt,
      message: "Missing reservation number for description update.",
    };
  }

  let lookup = await findReservationObfuscatedIdByPnrHttp(session, pnrDigits);
  if (!lookup.ok && lookup.authExpired) {
    clearCachedSession(scopeKey);
    const refreshed = await refreshSessionOrRelogin(session, params.deviceId);
    if (!refreshed.ok) {
      return {
        ok: false,
        authenticated: false,
        reservationNumber: pnrDigits,
        description: nextDescription,
        durationMs: Date.now() - startedAt,
        message: refreshed.message,
      };
    }
    session = refreshed.session;
    lookup = await findReservationObfuscatedIdByPnrHttp(session, pnrDigits);
  }

  if (!lookup.ok || !lookup.obfuscatedId) {
    return {
      ok: false,
      authenticated: !lookup.authExpired,
      reservationNumber: pnrDigits,
      description: nextDescription,
      durationMs: Date.now() - startedAt,
      message: lookup.error || `Reservation #${pnrDigits} was not found on BookMeBus.`,
    };
  }

  const fallbackResult = await tryEdit(lookup.obfuscatedId);
  const durationMs = Date.now() - startedAt;
  if (!fallbackResult.ok) {
    return {
      ok: false,
      authenticated: fallbackResult.authenticated,
      ...(fallbackResult.lockedByBookMeBus ? { lockedByBookMeBus: true } : {}),
      reservationNumber: pnrDigits,
      description: nextDescription,
      durationMs,
      message: fallbackResult.error || `Failed to update description for #${pnrDigits}.`,
    };
  }

  return {
    ok: true,
    authenticated: true,
    reservationNumber: pnrDigits,
    description: nextDescription,
    durationMs,
    message: `Updated description for #${pnrDigits} in ${(durationMs / 1000).toFixed(2)}s.`,
  };
}

async function payReservationHttp(
  session: BookMeBusSessionData,
  obfuscatedId: string
): Promise<{
  ok: boolean;
  authExpired?: boolean;
  notFound?: boolean;
  error?: string;
}> {
  const fetchCsrfFromDetail = async (
    baseCookies: Record<string, string>
  ): Promise<{
    cookies: Record<string, string>;
    csrfToken: string;
    authExpired?: boolean;
    notFound?: boolean;
    error?: string;
  }> => {
    const detailUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${encodeURIComponent(
      obfuscatedId
    )}?cur_code=usd`;
    const detailRes = await fetch(detailUrl, {
      headers: { Cookie: cookieHeader(baseCookies) },
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    if (isAuthRedirectOrDenied(detailRes)) {
      return { cookies: baseCookies, csrfToken: "", authExpired: true, error: "BookMeBus session expired." };
    }
    if (detailRes.status === 404) {
      return { cookies: baseCookies, csrfToken: "", notFound: true, error: "Reservation was not found on BookMeBus." };
    }
    if (!detailRes.ok) {
      return { cookies: baseCookies, csrfToken: "", error: `Failed to load reservation page (HTTP ${detailRes.status}).` };
    }
    const html = await detailRes.text();
    const csrf = extractCsrfFromHtml(html);
    return {
      cookies: mergeCookies(baseCookies, detailRes),
      csrfToken: csrf,
    };
  };

  let activeCookies = session.cookies;
  let csrfToken = session.csrfToken;

  if (!csrfToken) {
    const fetched = await fetchCsrfFromDetail(activeCookies);
    if (fetched.authExpired) return { ok: false, authExpired: true, error: fetched.error };
    if (fetched.notFound) return { ok: false, notFound: true, error: fetched.error };
    if (fetched.error) return { ok: false, error: fetched.error };
    activeCookies = fetched.cookies;
    csrfToken = fetched.csrfToken;
  }

  const payUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservation_payments/${encodeURIComponent(
    obfuscatedId
  )}?cur_code=usd`;

  const doPut = (cookies: Record<string, string>, token: string) =>
    fetch(payUrl, {
      method: "PUT",
      headers: {
        Cookie: cookieHeader(cookies),
        "X-Requested-With": "XMLHttpRequest",
        "X-CSRF-Token": token,
        Accept: "application/json, text/javascript, */*; q=0.01",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        Referer: `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?cur_code=usd`,
      },
      body: "",
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });

  let payRes = await doPut(activeCookies, csrfToken);

  if (isAuthRedirectOrDenied(payRes) && payRes.status !== 403) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired." };
  }

  // Retry once with a fresh CSRF token if Rails rejects the stale token (422/403)
  if (payRes.status === 422 || payRes.status === 403) {
    const refreshed = await fetchCsrfFromDetail(activeCookies);
    if (refreshed.authExpired) return { ok: false, authExpired: true, error: refreshed.error };
    if (refreshed.notFound) return { ok: false, notFound: true, error: refreshed.error };
    if (refreshed.error) return { ok: false, error: refreshed.error };
    activeCookies = refreshed.cookies;
    csrfToken = refreshed.csrfToken;
    payRes = await doPut(activeCookies, csrfToken);
  }

  if (isAuthRedirectOrDenied(payRes)) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired while confirming payment." };
  }

  if (payRes.status === 404) {
    return { ok: false, notFound: true, error: "Reservation payment endpoint was not found on BookMeBus." };
  }

  const rawText = await payRes.text().catch(() => "");
  if (rawText) {
    try {
      const json = JSON.parse(rawText) as {
        error?: string;
        message?: string;
        error_message?: string;
        errors?: Record<string, unknown> | string[];
      };
      if (json.error) {
        return { ok: false, error: String(json.error) };
      }
      if (json.error_message) {
        return { ok: false, error: String(json.error_message) };
      }
      if (Array.isArray(json.errors) && json.errors.length > 0) {
        return { ok: false, error: json.errors.map(String).join("; ") };
      }
      if (json.errors && typeof json.errors === "object" && Object.keys(json.errors).length > 0) {
        const flat = Object.entries(json.errors)
          .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v)}`)
          .join("; ");
        return { ok: false, error: flat || "BookMeBus rejected payment confirmation." };
      }
    } catch {
      // Non-JSON success/redirect response is fine if HTTP < 400
    }
  }

  if (payRes.status >= 400) {
    return {
      ok: false,
      error: rawText.slice(0, 180) || `Payment confirmation failed (HTTP ${payRes.status}).`,
    };
  }

  return { ok: true };
}

export interface PayReservationResult {
  ok: boolean;
  authenticated: boolean;
  reservationNumber: string;
  durationMs: number;
  message: string;
}

export async function payBookMeBusReservation(params: {
  reservationNumber: string;
  reservationUrl?: string;
  deviceId?: string | null;
}): Promise<PayReservationResult> {
  const startedAt = Date.now();
  const scopeKey = resolveDeviceScope(params.deviceId) ?? ENV_SCOPE_KEY;
  const pnrDigits = params.reservationNumber.replace(/^R-/i, "").trim();

  const auth = await ensureSession(params.deviceId);
  if (!auth.ok) {
    return {
      ok: false,
      authenticated: false,
      reservationNumber: pnrDigits,
      durationMs: Date.now() - startedAt,
      message: auth.message,
    };
  }

  let session = auth.session;
  const candidateToken = extractReservationTokenFromUrl(params.reservationUrl);

  const tryPay = async (obfuscatedId: string) => {
    let res = await payReservationHttp(session, obfuscatedId);
    if (!res.ok && res.authExpired) {
      clearCachedSession(scopeKey);
      const refreshed = await refreshSessionOrRelogin(session, params.deviceId);
      if (!refreshed.ok) {
        return {
          ok: false as const,
          authenticated: false,
          error: refreshed.message,
        };
      }
      session = refreshed.session;
      res = await payReservationHttp(session, obfuscatedId);
    }
    return {
      ...res,
      authenticated: !res.authExpired,
    };
  };

  if (candidateToken) {
    const directResult = await tryPay(candidateToken);
    if (directResult.ok) {
      const durationMs = Date.now() - startedAt;
      return {
        ok: true,
        authenticated: true,
        reservationNumber: pnrDigits,
        durationMs,
        message: `Marked #${pnrDigits || candidateToken} as PAID in ${(durationMs / 1000).toFixed(2)}s.`,
      };
    }
    if (!directResult.authenticated) {
      return {
        ok: false,
        authenticated: false,
        reservationNumber: pnrDigits,
        durationMs: Date.now() - startedAt,
        message: directResult.error || "BookMeBus session expired.",
      };
    }
    if (!directResult.notFound || !pnrDigits) {
      return {
        ok: false,
        authenticated: true,
        reservationNumber: pnrDigits,
        durationMs: Date.now() - startedAt,
        message: directResult.error || "Failed to mark reservation as PAID.",
      };
    }
  }

  if (!pnrDigits) {
    return {
      ok: false,
      authenticated: true,
      reservationNumber: "",
      durationMs: Date.now() - startedAt,
      message: "Missing reservation number for payment confirmation.",
    };
  }

  let lookup = await findReservationObfuscatedIdByPnrHttp(session, pnrDigits);
  if (!lookup.ok && lookup.authExpired) {
    clearCachedSession(scopeKey);
    const refreshed = await refreshSessionOrRelogin(session, params.deviceId);
    if (!refreshed.ok) {
      return {
        ok: false,
        authenticated: false,
        reservationNumber: pnrDigits,
        durationMs: Date.now() - startedAt,
        message: refreshed.message,
      };
    }
    session = refreshed.session;
    lookup = await findReservationObfuscatedIdByPnrHttp(session, pnrDigits);
  }

  if (!lookup.ok || !lookup.obfuscatedId) {
    return {
      ok: false,
      authenticated: !lookup.authExpired,
      reservationNumber: pnrDigits,
      durationMs: Date.now() - startedAt,
      message: lookup.error || `Reservation #${pnrDigits} was not found on BookMeBus.`,
    };
  }

  const fallbackResult = await tryPay(lookup.obfuscatedId);
  const durationMs = Date.now() - startedAt;
  if (!fallbackResult.ok) {
    return {
      ok: false,
      authenticated: fallbackResult.authenticated,
      reservationNumber: pnrDigits,
      durationMs,
      message: fallbackResult.error || `Failed to mark #${pnrDigits} as PAID.`,
    };
  }

  return {
    ok: true,
    authenticated: true,
    reservationNumber: pnrDigits,
    durationMs,
    message: `Marked #${pnrDigits} as PAID in ${(durationMs / 1000).toFixed(2)}s.`,
  };
}

async function findReservationObfuscatedIdByPnrHttp(
  session: BookMeBusSessionData,
  pnrDigits: string
): Promise<{ ok: boolean; obfuscatedId?: string; authExpired?: boolean; error?: string }> {
  // BookMeBus reservation search matches bare PNR digits only (searching with "R-" returns no matches).
  const searchUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd&query_param=${encodeURIComponent(
    pnrDigits
  )}`;
  const res = await fetch(searchUrl, {
    headers: { Cookie: cookieHeader(session.cookies) },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });

  if (isAuthRedirectOrDenied(res)) {
    return { ok: false, authExpired: true, error: "BookMeBus session expired." };
  }

  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location") ?? "";
    const locMatch = loc.match(/\/reservations\/([A-Za-z0-9_-]{6,})/i);
    if (locMatch?.[1] && !/^(new|edit)$/i.test(locMatch[1])) {
      return { ok: true, obfuscatedId: locMatch[1] };
    }
    return { ok: false, error: `Reservation R-${pnrDigits} was not found on BookMeBus.` };
  }

  if (!res.ok) {
    return {
      ok: false,
      error: `Failed to search reservation R-${pnrDigits} (HTTP ${res.status}).`,
    };
  }

  const html = await res.text();
  const rows = parseReservationsHtml(html);
  const exactRow =
    rows.find((r) => r.reservationNo === `R-${pnrDigits}` && r.obfuscatedId) ??
    rows.find((r) => r.obfuscatedId);

  if (exactRow?.obfuscatedId) {
    return { ok: true, obfuscatedId: exactRow.obfuscatedId };
  }

  const hrefMatch = html.match(/href="[^"]*\/reservations\/([A-Za-z0-9_-]{8,})[^"]*"/i);
  if (hrefMatch?.[1] && !/^(new|edit)$/i.test(hrefMatch[1])) {
    return { ok: true, obfuscatedId: hrefMatch[1] };
  }

  return { ok: false, error: `Reservation R-${pnrDigits} was not found on BookMeBus.` };
}

export interface BookMeBusExecutionResult {
  status: BookingStatus;
  message: string;
  matchedScheduleText?: string;
  reservationNumber?: string;
  reservationUrl?: string;
  durationMs: number;
}

async function executeBookMeBusViaHttp(
  item: BookMeBusQueueItem,
  dryRun: boolean,
  startedAt: number,
  deviceId?: string | null
): Promise<BookMeBusExecutionResult> {
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;
  const auth = await ensureSession(deviceId);
  if (!auth.ok) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: auth.message,
    };
  }

  let session = auth.session;
  if (!session.csrfToken) {
    const refreshed = await refreshSessionOrRelogin(session, deviceId);
    if (!refreshed.ok) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        message: refreshed.message,
      };
    }
    session = refreshed.session;
  }

  const tripsUrl = `${BOOKMEBUS_BASE_URL}/admin/lite_trip_availabilities.json?on_date=${encodeURIComponent(
    item.bookmebusDate
  )}&origin_id=${item.fromId}&destination_id=${item.toId}&cur_code=usd&round_trip=false`;

  let tripsRes = await fetch(tripsUrl, {
    headers: {
      Cookie: cookieHeader(session.cookies),
      Accept: "application/json",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });

  if (isAuthRedirectOrDenied(tripsRes)) {
    clearCachedSession(scopeKey);
    const refreshed = await refreshSessionOrRelogin(session, deviceId);
    if (!refreshed.ok) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        message: refreshed.message,
      };
    }
    session = refreshed.session;
    tripsRes = await fetch(tripsUrl, {
      headers: {
        Cookie: cookieHeader(session.cookies),
        Accept: "application/json",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });
  }

  if (!tripsRes.ok) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: `Failed to fetch BookMeBus trips (HTTP ${tripsRes.status}).`,
    };
  }

  const tripsRaw = (await tripsRes.json()) as BmbTripResult[] | { data?: BmbTripResult[] };
  const trips = Array.isArray(tripsRaw) ? tripsRaw : (tripsRaw.data ?? []);

  if (trips.length === 0) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: `No trips returned on ${item.bookmebusDate} for ${getBookMeBusLocationName(
        item.fromId
      )} -> ${getBookMeBusLocationName(item.toId)}.`,
    };
  }

  const targetTime = normalizeDepartureTime(item.departureTime);
  let sawDeparted = false;
  let sawUnavailable = false;
  let matchedTrip: BmbTripResult | null = null;
  let matchedTimeStr = "";

  for (const trip of trips) {
    const tTime = getTripDepartureTime(trip);
    if (tTime !== targetTime) continue;

    if (trip.attributes?.departure_over) {
      sawDeparted = true;
      continue;
    }
    if (trip.attributes?.service_available === false || trip.attributes?.is_able_to_hold === false) {
      sawUnavailable = true;
      continue;
    }
    matchedTrip = trip;
    matchedTimeStr = tTime;
    break;
  }

  if (!matchedTrip || !matchedTrip.attributes) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: sawDeparted
        ? `Trip at ${targetTime} on ${item.bookmebusDate} has already departed.`
        : sawUnavailable
          ? `Trip at ${targetTime} on ${item.bookmebusDate} is unavailable or cannot be held.`
          : `No active trip found at ${targetTime} on ${item.bookmebusDate}.`,
    };
  }

  const attrs = matchedTrip.attributes;
  const stopTimes = attrs.stop_times ?? [];
  const tripId = Number(attrs.trip_id ?? matchedTrip.id);
  const fromStopId = Number(attrs.from_stop_id ?? stopTimes[0]?.stop_id ?? stopTimes[0]?.stop?.id);
  const toStopId = Number(
    attrs.to_stop_id ??
      stopTimes[stopTimes.length - 1]?.stop_id ??
      stopTimes[stopTimes.length - 1]?.stop?.id
  );
  const fromStopTimeId = Number(stopTimes[0]?.id);
  const toStopTimeId = Number(stopTimes[stopTimes.length - 1]?.id);
  const vehicleName = attrs.vehicle_type?.name || "Vehicle";
  const matchedScheduleText = `${matchedTimeStr} | ${vehicleName} (#${tripId})`;

  let layoutFetch = await fetchTripSeatLayoutHttp(session, {
    tripId,
    fromStopId,
    toStopId,
    isoDate: item.isoDate,
  });

  if (!layoutFetch.ok && layoutFetch.authExpired) {
    clearCachedSession(scopeKey);
    const refreshed = await refreshSessionOrRelogin(session, deviceId);
    if (!refreshed.ok) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        matchedScheduleText,
        message: refreshed.message,
      };
    }
    session = refreshed.session;
    layoutFetch = await fetchTripSeatLayoutHttp(session, {
      tripId,
      fromStopId,
      toStopId,
      isoDate: item.isoDate,
    });
  }

  if (!layoutFetch.ok) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      message: layoutFetch.error,
    };
  }

  const layoutJson = layoutFetch.data;
  const layoutStops = layoutJson.attributes?.stop_times ?? [];
  const topLayouts = layoutJson.attributes?.layouts;

  const phoneInfo = classifyPhone(item.phoneRaw);
  const targetPhone = item.isForeignPhone
    ? item.normalizedPhone
    : item.normalizedPhone || phoneInfo.cambodiaE164;

  const handleExistingHeldReservation = async (matched: {
    obfuscatedId: string;
    reservationNumber: string;
    existingPhone: string;
  }): Promise<BookMeBusExecutionResult> => {
    let existingObfuscatedId = matched.obfuscatedId;
    const resDigits = matched.reservationNumber.replace(/^R-/i, "").trim();
    const formattedResNo = resDigits ? `R-${resDigits}` : "";

    if (!existingObfuscatedId && resDigits) {
      let lookup = await findReservationObfuscatedIdByPnrHttp(session, resDigits);
      if (!lookup.ok && lookup.authExpired) {
        clearCachedSession(scopeKey);
        const refreshed = await refreshSessionOrRelogin(session, deviceId);
        if (refreshed.ok) {
          session = refreshed.session;
          lookup = await findReservationObfuscatedIdByPnrHttp(session, resDigits);
        }
      }
      if (lookup.ok && lookup.obfuscatedId) {
        existingObfuscatedId = lookup.obfuscatedId;
      }
    }

    const existingUrl = existingObfuscatedId
      ? `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${existingObfuscatedId}?cur_code=usd`
      : undefined;

    if (dryRun) {
      const durationMs = Date.now() - startedAt;
      const alreadyMatches = phonesMatch(matched.existingPhone, targetPhone);
      return {
        status: "dry_run_ok",
        durationMs,
        matchedScheduleText,
        reservationNumber: formattedResNo || undefined,
        reservationUrl: existingUrl,
        message: alreadyMatches
          ? `Dry run OK in ${(durationMs / 1000).toFixed(2)}s: found existing hold ${
              formattedResNo || item.description
            } already using phone ${targetPhone}.`
          : `Dry run OK in ${(durationMs / 1000).toFixed(2)}s: found existing hold ${
              formattedResNo || item.description
            } (current phone: ${matched.existingPhone || "empty"}) → will update to ${targetPhone}.`,
      };
    }

    if (targetPhone && !phonesMatch(matched.existingPhone, targetPhone)) {
      if (!existingObfuscatedId) {
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          matchedScheduleText,
          reservationNumber: formattedResNo || undefined,
          reservationUrl: existingUrl,
          message: `Found existing hold ${
            formattedResNo || item.description
          } on seat(s) [${item.seats.join(", ")}], but could not locate reservation ID to update phone to ${targetPhone}.`,
        };
      }

      const editRes = await updatePhoneWithRetryAndVerify({
        session,
        scopeKey,
        deviceId,
        obfuscatedId: existingObfuscatedId,
        targetPhone,
      });
      session = editRes.session;

      if (!editRes.ok) {
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          matchedScheduleText,
          reservationNumber: formattedResNo || undefined,
          reservationUrl: existingUrl,
          message: `Found existing hold ${
            formattedResNo || existingObfuscatedId
          }, but phone update failed: ${editRes.error}`,
        };
      }

      const durationMs = Date.now() - startedAt;
      return {
        status: "booked",
        durationMs,
        matchedScheduleText,
        reservationNumber: formattedResNo || undefined,
        reservationUrl: existingUrl,
        message: `Found existing hold ${formattedResNo || ""} (${
          item.description
        }) & updated phone from ${matched.existingPhone || "placeholder"} to ${targetPhone} in ${(
          durationMs / 1000
        ).toFixed(2)}s.`,
      };
    }

    const durationMs = Date.now() - startedAt;
    return {
      status: "booked",
      durationMs,
      matchedScheduleText,
      reservationNumber: formattedResNo || undefined,
      reservationUrl: existingUrl,
      message: `Reservation ${formattedResNo || ""} (${
        item.description
      }) is already held with phone ${targetPhone}.`,
    };
  };

  const reservedSeats: Record<string, BmbSeatCell[]> = {};
  const legsWithSeats = layoutStops.filter(
    (st) => st.layouts && Object.keys(st.layouts).length > 0 && !st.is_last_stop
  );

  for (const st of legsWithSeats) {
    const stopIdKey = String(st.stop?.id ?? "");
    if (!stopIdKey) continue;
    const stopSeatsMap = new Map<string, BmbSeatCell>();
    const richSeatsMap = extractRichSeatsByLabel(topLayouts?.[stopIdKey]);

    for (const [layerName, rows] of Object.entries(st.layouts ?? {})) {
      for (const row of rows) {
        for (const cell of row) {
          if (cell && cell.label) {
            stopSeatsMap.set(cell.label.trim(), { ...cell, layer: cell.layer || layerName });
          }
        }
      }
    }

    const pickedForStop: BmbSeatCell[] = [];
    for (const rawSeat of item.seats) {
      const seatLabel = rawSeat.trim();
      const seatObj = stopSeatsMap.get(seatLabel);
      if (!seatObj) {
        return {
          status: "conflict",
          durationMs: Date.now() - startedAt,
          matchedScheduleText,
          message: `Seat ${seatLabel} does not exist on ${matchedScheduleText}.`,
        };
      }

      const richCell = richSeatsMap.get(seatLabel);
      const isOccupied =
        seatObj.status !== 0 || (richCell ? Number(richCell.status ?? 0) !== 0 : false);

      if (isOccupied) {
        const matchedExisting = findMatchingHeldReservationOnSeats({
          item,
          fromStopId,
          topLayouts,
        });
        if (matchedExisting) {
          return handleExistingHeldReservation(matchedExisting);
        }

        const effectiveStatus = richCell?.status ?? seatObj.status;
        return {
          status: "conflict",
          durationMs: Date.now() - startedAt,
          matchedScheduleText,
          message: `Seat ${seatLabel} is already booked/held on ${
            st.stop?.name || "route"
          }${formatOccupiedSeatHolder(richCell)} (status ${effectiveStatus}).`,
        };
      }

      pickedForStop.push({
        ...seatObj,
        gender: seatObj.gender || "male",
        nationality: seatObj.nationality || "cambodian",
        fare: typeof attrs.local_price === "number" ? attrs.local_price : seatObj.fare,
      });
    }
    reservedSeats[stopIdKey] = pickedForStop;
  }

  if (Object.keys(reservedSeats).length === 0) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      message: "Seat layout returned no bookable stops.",
    };
  }

  if (dryRun) {
    const durationMs = Date.now() - startedAt;
    return {
      status: "dry_run_ok",
      durationMs,
      matchedScheduleText,
      message: `Dry run OK in ${(durationMs / 1000).toFixed(2)}s: seat(s) [${item.seats.join(
        ", "
      )}] available on ${matchedScheduleText}${
        item.isForeignPhone
          ? ` (will Hold with ${BOOKMEBUS_FALLBACK_CAMBODIA_PHONE}, then Edit to ${item.normalizedPhone})`
          : ""
      }.`,
    };
  }

  const initialPhoneE164 = item.isForeignPhone
    ? BOOKMEBUS_FALLBACK_CAMBODIA_E164
    : phoneInfo.cambodiaE164;

  const createPayload = {
    reservations: [
      {
        trip_id: tripId,
        from_stop_time_id: fromStopTimeId,
        to_stop_time_id: toStopTimeId,
        reserved_seats: reservedSeats,
        departure_date: item.bookmebusDate,
        price_type: "agency",
        contact_phone: initialPhoneE164,
        secondary_contact_phone: "",
        is_request_pickup: false,
        pickup_address: "",
        pickup_note: "",
        contact_email: "",
        external_ref: "",
        description: item.description,
        commission_fee: 0,
        include_return_reservation: false,
        missing_reference_codes: [],
        paid_with_driver: false,
      },
    ],
    status: "on_hold",
    agency_id: String(item.agencyId),
    ticket_type: "agency",
    promotional_code: "",
    agency_retail_id: "",
    is_membership_point_redemption: false,
    cur_code: "usd",
  };

  const submitReservation = (activeSession: BookMeBusSessionData) =>
    fetch(`${BOOKMEBUS_BASE_URL}/admin/trip_reservation_with_cashes.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "X-CSRF-Token": activeSession.csrfToken,
        Cookie: cookieHeader(activeSession.cookies),
        Referer: `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets/new?cur_code=usd`,
      },
      body: JSON.stringify(createPayload),
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });

  type CreateReservationJson = {
    error?: unknown;
    message?: string;
    data?: {
      attributes?: {
        reservations?: Array<{
          id?: string;
          number?: string;
          code?: string;
        }>;
      };
    };
  };

  const parseCreateResponse = (text: string): CreateReservationJson => {
    try {
      return text ? (JSON.parse(text) as CreateReservationJson) : {};
    } catch {
      return {};
    }
  };

  let createRes = await submitReservation(session);
  let createText = await createRes.text();
  let createJson = parseCreateResponse(createText);

  const isCsrfError422 =
    createRes.status === 422 &&
    (/authenticity|csrf/i.test(createText) || (!createJson.error && !createJson.message));

  if (isAuthRedirectOrDenied(createRes) || isCsrfError422) {
    clearCachedSession(scopeKey);
    const refreshed = await refreshSessionOrRelogin(session, deviceId);
    if (!refreshed.ok) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        matchedScheduleText,
        message: refreshed.message,
      };
    }
    session = refreshed.session;
    createRes = await submitReservation(session);
    createText = await createRes.text();
    createJson = parseCreateResponse(createText);
  }

  if (!createRes.ok || createJson.error) {
    const errText =
      typeof createJson.error === "string"
        ? createJson.error
        : JSON.stringify(createJson.error || createJson.message || `HTTP ${createRes.status}`);

    // Race-condition fallback: if BookMeBus says seat is already chosen, re-check if it belongs to this same ticket
    if (/already\s+chosen/i.test(errText)) {
      const recheckLayout = await fetchTripSeatLayoutHttp(session, {
        tripId,
        fromStopId,
        toStopId,
        isoDate: item.isoDate,
      });
      if (recheckLayout.ok) {
        const matchedExisting = findMatchingHeldReservationOnSeats({
          item,
          fromStopId,
          topLayouts: recheckLayout.data.attributes?.layouts,
        });
        if (matchedExisting) {
          return handleExistingHeldReservation(matchedExisting);
        }
      }
    }

    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      message: `BookMeBus Hold rejected: ${errText}`,
    };
  }

  const createdRes = createJson.data?.attributes?.reservations?.[0];
  let obfuscatedId = createdRes?.id ? String(createdRes.id) : "";
  let reservationNumber = createdRes?.number || createdRes?.code || "";
  if (reservationNumber && !reservationNumber.startsWith("R-")) {
    reservationNumber = `R-${reservationNumber}`;
  }

  if (!obfuscatedId || !reservationNumber) {
    const postHoldLayout = await fetchTripSeatLayoutHttp(session, {
      tripId,
      fromStopId,
      toStopId,
      isoDate: item.isoDate,
    });
    if (postHoldLayout.ok) {
      const found = extractHeldReservationFromLayout({
        seats: item.seats,
        fromStopId,
        topLayouts: postHoldLayout.data.attributes?.layouts,
      });
      if (found) {
        obfuscatedId = obfuscatedId || found.obfuscatedId;
        if (!reservationNumber && found.reservationNumber) {
          reservationNumber = `R-${found.reservationNumber}`;
        }
      }
    }
  }

  if (!obfuscatedId) {
    const listCheck = await fetchLiveBookMeBusTransactions(deviceId);
    const match = listCheck.transactions.find(
      (t) =>
        (reservationNumber && t.reservationNo === reservationNumber) ||
        t.contact.includes(BOOKMEBUS_FALLBACK_CAMBODIA_PHONE.slice(1))
    );
    if (match) {
      obfuscatedId = match.obfuscatedId;
      reservationNumber = reservationNumber || match.reservationNo;
    }
  }

  const reservationUrl = obfuscatedId
    ? `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}?cur_code=usd`
    : undefined;

  // Foreign phone workflow: Hold with 012786000, then Edit reservation to original foreign phone
  if (item.isForeignPhone) {
    if (!obfuscatedId) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        matchedScheduleText,
        reservationNumber,
        reservationUrl,
        message: `Held reservation ${reservationNumber || ""} with ${BOOKMEBUS_FALLBACK_CAMBODIA_PHONE}, but could not locate reservation ID to edit foreign phone ${item.normalizedPhone}.`,
      };
    }

    const editResult = await updatePhoneWithRetryAndVerify({
      session,
      scopeKey,
      deviceId,
      obfuscatedId,
      targetPhone: item.normalizedPhone,
    });
    session = editResult.session;

    if (!editResult.ok) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        matchedScheduleText,
        reservationNumber,
        reservationUrl,
        message: `Held ${reservationNumber || obfuscatedId}, but phone edit failed: ${editResult.error}`,
      };
    }

    const durationMs = Date.now() - startedAt;
    return {
      status: "booked",
      durationMs,
      matchedScheduleText,
      reservationNumber,
      reservationUrl,
      message: `Held ${reservationNumber ? `${reservationNumber} ` : ""}& updated foreign phone to ${
        item.normalizedPhone
      } in ${(durationMs / 1000).toFixed(2)}s (${item.agencyName}).`,
    };
  }

  const durationMs = Date.now() - startedAt;
  return {
    status: "booked",
    durationMs,
    matchedScheduleText,
    reservationNumber,
    reservationUrl,
    message: `Held seat(s) [${item.seats.join(", ")}] ${
      reservationNumber ? `(${reservationNumber}) ` : ""
    }as ${item.agencyName} in ${(durationMs / 1000).toFixed(2)}s.`,
  };
}

async function getWarmVisualPage(scopeKey: string): Promise<Page> {
  const existing = globalForBmb.__bmbWarmBrowser;
  if (existing && existing.scopeKey === scopeKey && !existing.page.isClosed()) {
    return existing.page;
  }
  if (existing) {
    globalForBmb.__bmbWarmBrowser = undefined;
    await existing.context.close().catch(() => undefined);
  }
  if (process.env.VERCEL === "1") {
    throw new Error(
      "Show Browser Window mode is not available on Vercel Serverless. Uncheck 'Show Browser Window' to use fast REST API mode."
    );
  }
  const userDataDir = deviceUserDataDir(scopeKey);
  await fs.mkdir(userDataDir, { recursive: true });
  const playwrightModule = "playwright";
  const { chromium } = (await import(playwrightModule)) as typeof import("playwright");
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1360, height: 900 },
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const state: WarmBmbBrowser = { context, page, scopeKey };
  globalForBmb.__bmbWarmBrowser = state;
  context.on("close", () => {
    if (globalForBmb.__bmbWarmBrowser === state) {
      globalForBmb.__bmbWarmBrowser = undefined;
    }
  });
  return page;
}

async function executeBookMeBusVisualPlaywright(
  item: BookMeBusQueueItem,
  dryRun: boolean,
  startedAt: number,
  deviceId?: string | null
): Promise<BookMeBusExecutionResult> {
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;
  try {
    const page = await getWarmVisualPage(scopeKey);
    const targetUrl = buildBookMeBusSellTicketsUrl(
      item.bookmebusDate,
      item.fromId,
      item.toId
    );
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 20000 });

    if (page.url().includes("/sessions/new")) {
      const creds = await readStoredBookMeBusCredentials(deviceId);
      if (!creds) {
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          message: "Not logged into BookMeBus. Click 'Login / Connect BookMeBus' first.",
        };
      }
      await page.locator("#service_session_username").fill(creds.username);
      await page.locator("#service_session_password").fill(creds.password);
      await page.locator('input[type="submit"][value="Login"]').click();
      await page.waitForURL((u) => !u.pathname.includes("/sessions/new"), { timeout: 15000 });
      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
    }

    await page.locator(".row.con-box").first().waitFor({ state: "visible", timeout: 12000 });

    const targetTime = normalizeDepartureTime(item.departureTime);
    const tripCards = page.locator(".row.con-box");
    const count = await tripCards.count();
    let targetCardIdx = -1;
    for (let i = 0; i < count; i++) {
      const timeText = await tripCards
        .nth(i)
        .locator(".font-20.text-black.text-bold")
        .first()
        .innerText()
        .catch(() => "");
      if (normalizeDepartureTime(timeText) === targetTime) {
        targetCardIdx = i;
        break;
      }
    }

    if (targetCardIdx === -1) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        message: `No BookMeBus trip found at ${targetTime} on ${item.bookmebusDate}.`,
      };
    }

    const card = tripCards.nth(targetCardIdx);
    await card.locator("button.btn-book").first().click();

    const seatPanel = page.locator(".seat-selection-container").first();
    await seatPanel.locator("span.seat").first().waitFor({ state: "visible", timeout: 10000 });

    for (const rawSeat of item.seats) {
      const seatLabel = rawSeat.trim();
      const seatLocator = seatPanel
        .locator("span.seat")
        .filter({ hasText: new RegExp(`^${seatLabel}$`) })
        .first();
      const cls = (await seatLocator.getAttribute("class").catch(() => "")) || "";
      if (!cls.includes("seat-available")) {
        return {
          status: "conflict",
          durationMs: Date.now() - startedAt,
          message: `Seat ${seatLabel} is unavailable on BookMeBus.`,
        };
      }
      await seatLocator.click();
    }

    if (dryRun) {
      await page.waitForTimeout(1000);
      for (const rawSeat of item.seats) {
        await seatPanel
          .locator("span.seat")
          .filter({ hasText: new RegExp(`^${rawSeat.trim()}$`) })
          .first()
          .click()
          .catch(() => undefined);
      }
      const durationMs = Date.now() - startedAt;
      return {
        status: "dry_run_ok",
        durationMs,
        message: `Dry run OK in ${(durationMs / 1000).toFixed(2)}s (visual check passed).`,
      };
    }

    await seatPanel.getByRole("button", { name: /continue/i }).click();
    await page.waitForURL((u) => u.pathname.includes("/sell_tickets/new"), { timeout: 15000 });
    await page.locator("#unique-contact-phone").waitFor({ state: "visible", timeout: 10000 });

    // Select Ticket type = Agency
    await page.locator(".Select-control").first().click();
    await page.locator(".Select-option").filter({ hasText: /^Agency$/i }).first().click();

    // Select Agency dropdown (now at .Select index 1)
    await page.locator(".Select-control").nth(1).click();
    await page
      .locator(".Select-option")
      .filter({ hasText: new RegExp(item.agencyName, "i") })
      .first()
      .click();

    // Fill Mobile number * (012786000 if foreign, or Cambodia local number)
    const phoneInfo = classifyPhone(item.phoneRaw);
    const mobileVal = item.isForeignPhone
      ? BOOKMEBUS_FALLBACK_CAMBODIA_PHONE
      : phoneInfo.cambodiaLocal;
    await page.locator("#unique-contact-phone").fill(mobileVal);

    // Fill Description
    await page.locator('textarea[placeholder="What\'s the booker name?"]').fill(item.description);

    // Click Hold and capture reservation response
    const holdResPromise = page
      .waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().includes("/admin/trip_reservation_with_cashes.json"),
        { timeout: 15000 }
      )
      .catch(() => null);

    await page.locator("button.btn.btn-warning", { hasText: /^Hold$/i }).click();
    const holdRes = await holdResPromise;
    const holdJson = holdRes
      ? ((await holdRes.json().catch(() => ({}))) as {
          data?: { attributes?: { reservations?: Array<{ id?: string; number?: string }> } };
        })
      : {};
    const created = holdJson.data?.attributes?.reservations?.[0];
    let obfuscatedId = created?.id ? String(created.id) : "";
    let reservationNumber = created?.number ? `R-${created.number}` : "";

    if (item.isForeignPhone) {
      if (!obfuscatedId) {
        const listCheck = await fetchLiveBookMeBusTransactions(deviceId);
        const match = listCheck.transactions.find(
          (t) =>
            (reservationNumber && t.reservationNo === reservationNumber) ||
            t.contact.includes(BOOKMEBUS_FALLBACK_CAMBODIA_PHONE.slice(1))
        );
        if (match) {
          obfuscatedId = match.obfuscatedId;
          reservationNumber = reservationNumber || match.reservationNo;
        }
      }

      if (!obfuscatedId) {
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          reservationNumber,
          message: `Held ${reservationNumber || "reservation"} with ${BOOKMEBUS_FALLBACK_CAMBODIA_PHONE}, but could not locate reservation ID to edit foreign phone ${item.normalizedPhone}.`,
        };
      }

      await page.goto(
        `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}/edit?cur_code=usd`,
        { waitUntil: "domcontentloaded", timeout: 15000 }
      );
      const phoneInput = page.locator(
        'form[name="save-edit-reservation"] input[name="contact_phone"]'
      );
      await phoneInput.waitFor({ state: "visible", timeout: 10000 });
      await phoneInput.fill(item.normalizedPhone);
      await Promise.all([
        page
          .waitForURL((u) => !u.pathname.includes("/edit"), { timeout: 15000 })
          .catch(() => null),
        page
          .locator('form[name="save-edit-reservation"] button.btn.btn-primary')
          .click(),
      ]);
      await page.goto(
        `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}/edit?cur_code=usd`,
        { waitUntil: "domcontentloaded", timeout: 15000 }
      );
      const verifiedPhone = (await phoneInput.inputValue().catch(() => "")).trim();
      if (!phonesMatch(verifiedPhone, item.normalizedPhone)) {
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          reservationNumber,
          reservationUrl: `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}?cur_code=usd`,
          message: `Held ${reservationNumber || obfuscatedId}, but phone update did not persist (still ${
            verifiedPhone || "empty"
          }).`,
        };
      }
    }

    const durationMs = Date.now() - startedAt;
    return {
      status: "booked",
      durationMs,
      reservationNumber,
      reservationUrl: obfuscatedId
        ? `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}?cur_code=usd`
        : undefined,
      message: item.isForeignPhone
        ? `Held ${reservationNumber} & edited foreign phone to ${item.normalizedPhone} in ${(
            durationMs / 1000
          ).toFixed(2)}s.`
        : `Held seat(s) [${item.seats.join(", ")}] ${reservationNumber} as ${item.agencyName} in ${(
            durationMs / 1000
          ).toFixed(2)}s.`,
    };
  } catch (error) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message:
        error instanceof Error ? `BookMeBus error: ${error.message}` : "BookMeBus automation error.",
    };
  }
}

async function executeBookMeBusPhoneEditViaHttp(
  item: BookMeBusQueueItem,
  dryRun: boolean,
  startedAt: number,
  deviceId?: string | null
): Promise<BookMeBusExecutionResult> {
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;
  const pnrDigits = item.ticketId.replace(/^R-/i, "").trim();
  const targetPhone = (item.normalizedPhone || item.phoneRaw).replace(/[^\d+]/g, "");
  const reservationNumber = `R-${pnrDigits}`;

  const auth = await ensureSession(deviceId);
  if (!auth.ok) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      reservationNumber,
      message: auth.message,
    };
  }

  let session = auth.session;

  let lookup = await findReservationObfuscatedIdByPnrHttp(session, pnrDigits);
  if (!lookup.ok && lookup.authExpired) {
    clearCachedSession(scopeKey);
    const refreshed = await refreshSessionOrRelogin(session, deviceId);
    if (!refreshed.ok) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        reservationNumber,
        message: refreshed.message,
      };
    }
    session = refreshed.session;
    lookup = await findReservationObfuscatedIdByPnrHttp(session, pnrDigits);
  }

  if (!lookup.ok || !lookup.obfuscatedId) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      reservationNumber,
      message: lookup.error || `Reservation ${reservationNumber} was not found.`,
    };
  }

  const obfuscatedId = lookup.obfuscatedId;
  const reservationUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}?cur_code=usd`;

  let editResult = await editReservationPhoneHttp(session, obfuscatedId, targetPhone, {
    dryRun,
  });
  if (!editResult.ok && editResult.authExpired) {
    clearCachedSession(scopeKey);
    const refreshed = await refreshSessionOrRelogin(session, deviceId);
    if (!refreshed.ok) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        reservationNumber,
        reservationUrl,
        message: refreshed.message,
      };
    }
    session = refreshed.session;
    editResult = await editReservationPhoneHttp(session, obfuscatedId, targetPhone, {
      dryRun,
    });
  }

  const durationMs = Date.now() - startedAt;
  if (!editResult.ok) {
    return {
      status: "failed",
      durationMs,
      reservationNumber,
      reservationUrl,
      message: editResult.error || `Failed to update ${reservationNumber} phone.`,
    };
  }

  if (dryRun) {
    return {
      status: "dry_run_ok",
      durationMs,
      reservationNumber,
      reservationUrl,
      message: `Dry run OK in ${(durationMs / 1000).toFixed(2)}s: found ${reservationNumber} (current phone: ${
        editResult.existingPhone || "empty"
      }) → will update to ${targetPhone}.`,
    };
  }

  return {
    status: "booked",
    durationMs,
    reservationNumber,
    reservationUrl,
    message: `Updated ${reservationNumber} phone to ${targetPhone} in ${(
      durationMs / 1000
    ).toFixed(2)}s (redBus).`,
  };
}

async function executeBookMeBusPhoneEditVisualPlaywright(
  item: BookMeBusQueueItem,
  dryRun: boolean,
  startedAt: number,
  deviceId?: string | null
): Promise<BookMeBusExecutionResult> {
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;
  const pnrDigits = item.ticketId.replace(/^R-/i, "").trim();
  const targetPhone = (item.normalizedPhone || item.phoneRaw).replace(/[^\d+]/g, "");
  const reservationNumber = `R-${pnrDigits}`;

  try {
    const page = await getWarmVisualPage(scopeKey);
    const searchUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd&query_param=${encodeURIComponent(
      pnrDigits
    )}`;
    await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 20000 });

    if (page.url().includes("/sessions/new")) {
      const creds = await readStoredBookMeBusCredentials(deviceId);
      if (!creds) {
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          reservationNumber,
          message: "Not logged into BookMeBus. Click 'Login / Connect BookMeBus' first.",
        };
      }
      await page.locator("#service_session_username").fill(creds.username);
      await page.locator("#service_session_password").fill(creds.password);
      await page.locator('input[type="submit"][value="Login"]').click();
      await page.waitForURL((u) => !u.pathname.includes("/sessions/new"), { timeout: 15000 });
      await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
    }

    const rowLink = page
      .locator(`a[href*="/reservations/"]:has-text("${pnrDigits}")`)
      .first()
      .or(page.locator('tbody a[href*="/reservations/"]').first());
    const href = await rowLink.getAttribute("href").catch(() => null);
    const idMatch = href?.match(/\/reservations\/([A-Za-z0-9_-]{6,})/i);
    if (!idMatch?.[1]) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        reservationNumber,
        message: `Reservation ${reservationNumber} was not found on BookMeBus.`,
      };
    }

    const obfuscatedId = idMatch[1];
    const reservationUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}?cur_code=usd`;
    await page.goto(
      `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}/edit?cur_code=usd`,
      { waitUntil: "domcontentloaded", timeout: 15000 }
    );

    const phoneInput = page.locator('form[name="save-edit-reservation"] input[name="contact_phone"]');
    await phoneInput.waitFor({ state: "visible", timeout: 10000 });
    const existingPhone = (await phoneInput.inputValue().catch(() => "")).trim();

    if (dryRun) {
      const durationMs = Date.now() - startedAt;
      return {
        status: "dry_run_ok",
        durationMs,
        reservationNumber,
        reservationUrl,
        message: `Dry run OK in ${(durationMs / 1000).toFixed(2)}s: found ${reservationNumber} (current phone: ${
          existingPhone || "empty"
        }) → will update to ${targetPhone}.`,
      };
    }

    await phoneInput.fill(targetPhone);
    await Promise.all([
      page.waitForURL((u) => !u.pathname.includes("/edit"), { timeout: 15000 }).catch(() => null),
      page
        .locator('form[name="save-edit-reservation"] button[type="submit"], form[name="save-edit-reservation"] input[type="submit"]')
        .first()
        .click(),
    ]);

    const durationMs = Date.now() - startedAt;
    return {
      status: "booked",
      durationMs,
      reservationNumber,
      reservationUrl,
      message: `Updated ${reservationNumber} phone to ${targetPhone} in ${(
        durationMs / 1000
      ).toFixed(2)}s (redBus).`,
    };
  } catch (error) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      reservationNumber,
      message:
        error instanceof Error ? `BookMeBus error: ${error.message}` : "BookMeBus edit error.",
    };
  }
}

/**
 * Executes a BookMeBus Agency Hold booking (and foreign-phone edit if non-Cambodian number)
 * or updates client phone on an existing reservation by PNR (redBus).
 */
export async function executeBookMeBusBooking(
  item: BookMeBusQueueItem,
  options: ExecutionOptions = {},
  deviceId?: string | null
): Promise<BookMeBusExecutionResult> {
  const startedAt = Date.now();
  const dryRun = Boolean(options.dryRun);
  const headless = options.headless ?? true;
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;

  if (item.taskType === "edit_phone") {
    const pnrDigits = item.ticketId.replace(/^R-/i, "").trim();
    const targetPhone = (item.normalizedPhone || item.phoneRaw).replace(/[^\d+]/g, "");
    if (!pnrDigits || !targetPhone) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        message: "Missing required PNR reservation number or client Phone number.",
      };
    }

    if (headless) {
      return runExclusive(scopeKey, () =>
        executeBookMeBusPhoneEditViaHttp(item, dryRun, startedAt, deviceId)
      );
    }

    return runExclusive(scopeKey, () =>
      executeBookMeBusPhoneEditVisualPlaywright(item, dryRun, startedAt, deviceId)
    );
  }

  if (
    item.fromId === null ||
    item.toId === null ||
    !item.bookmebusDate ||
    !item.departureTime ||
    item.seats.length === 0 ||
    item.agencyId === null
  ) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: "Missing required Route, Date, Time, Seat(s), or Agency.",
    };
  }

  if (headless) {
    return runExclusive(scopeKey, () => executeBookMeBusViaHttp(item, dryRun, startedAt, deviceId));
  }

  return runExclusive(scopeKey, () =>
    executeBookMeBusVisualPlaywright(item, dryRun, startedAt, deviceId)
  );
}

function stripHtmlPreserveLines(html: string): string {
  return decodeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function parseReservationDetailFields(detailHtml: string): Record<string, string> {
  const fields: Record<string, string> = {};
  const fieldRegex =
    /<label[^>]*class="[^"]*info-label[^"]*"[^>]*>([\s\S]*?)<\/label>\s*<p[^>]*class="[^"]*info-value[^"]*"[^>]*>([\s\S]*?)<\/p>/gi;
  for (const m of detailHtml.matchAll(fieldRegex)) {
    const label = stripHtml(m[1]).toLowerCase();
    const value = stripHtmlPreserveLines(m[2]);
    if (label && !(label in fields)) {
      fields[label] = value;
    }
  }
  return fields;
}

function rewriteRelativeMediaUrls(html: string): string {
  return html.replace(/(src|href)=(["'])\/(?!\/)([^"']*)\2/gi, `$1=$2${BOOKMEBUS_BASE_URL}/$3$2`);
}

/**
 * Fetches a BookMeBus reservation's 80mm receipt HTML plus full detail fields
 * (Phone, Secondary Phone, Description, Pickup) for Driver-Friendly 80mm printing.
 */
export async function fetchBookMeBusPrintData(
  idOrNumber: string,
  deviceId?: string | null
): Promise<{
  ok: boolean;
  requiresPayment?: boolean;
  data?: BookMeBusPrintData;
  message?: string;
}> {
  const cleaned = idOrNumber.trim();
  if (!cleaned) {
    return { ok: false, message: "Reservation ID or number is required." };
  }

  const auth = await ensureSession(deviceId);
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  const refreshed = await refreshSessionOrRelogin(auth.session, deviceId);
  if (!refreshed.ok) {
    return { ok: false, message: refreshed.message };
  }
  const session = refreshed.session;
  const headers = { Cookie: cookieHeader(session.cookies) };

  try {
    let obfuscatedId = cleaned;

    if (/^(?:R-)?\d{6,}$/i.test(cleaned)) {
      const digits = cleaned.replace(/^R-/i, "");
      const searchRes = await fetch(
        `${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd&query_param=${encodeURIComponent(
          digits
        )}`,
        { headers, signal: AbortSignal.timeout(12000) }
      );
      if (!searchRes.ok) {
        return {
          ok: false,
          message: `Failed to search reservation R-${digits} (HTTP ${searchRes.status}).`,
        };
      }
      const searchHtml = await searchRes.text();
      const rows = parseReservationsHtml(searchHtml);
      const exactRow =
        rows.find((r) => r.reservationNo === `R-${digits}` && r.obfuscatedId) ??
        rows.find((r) => r.obfuscatedId);

      if (exactRow?.obfuscatedId) {
        obfuscatedId = exactRow.obfuscatedId;
      } else {
        const hrefMatch = searchHtml.match(/href="[^"]*\/reservations\/([A-Za-z0-9_-]{8,})[^"]*"/i);
        if (!hrefMatch?.[1]) {
          return {
            ok: false,
            message: `Reservation R-${digits} was not found on BookMeBus.`,
          };
        }
        obfuscatedId = hrefMatch[1];
      }
    }

    const [printRes, detailRes] = await Promise.all([
      fetch(
        `${BOOKMEBUS_BASE_URL}/en/admin/reservation_printings/${encodeURIComponent(
          obfuscatedId
        )}?cur_code=usd`,
        { headers, redirect: "manual", signal: AbortSignal.timeout(12000) }
      ),
      fetch(
        `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${encodeURIComponent(
          obfuscatedId
        )}?cur_code=usd`,
        { headers, signal: AbortSignal.timeout(12000) }
      ),
    ]);

    if (printRes.status >= 300 && printRes.status < 400) {
      const loc = printRes.headers.get("location") ?? "";
      if (loc.includes("/sessions/new")) {
        return {
          ok: false,
          message: "BookMeBus session expired. Please sign in again.",
        };
      }
      return {
        ok: false,
        requiresPayment: true,
        message: "This ticket is still ON_HOLD. Please click Pay first before printing the receipt.",
      };
    }

    if (!printRes.ok) {
      return {
        ok: false,
        message: `Failed to load BookMeBus print receipt (HTTP ${printRes.status}).`,
      };
    }

    const printHtml = await printRes.text();
    const detailHtml = detailRes.ok ? await detailRes.text() : "";

    const mainMatch = printHtml.match(/<main\b[^>]*>[\s\S]*?<\/main>/i);
    if (!mainMatch) {
      return {
        ok: false,
        message: "Could not locate receipt content on BookMeBus print page (session may have expired).",
      };
    }

    const receiptMainHtml = rewriteRelativeMediaUrls(mainMatch[0]);
    const fields = parseReservationDetailFields(detailHtml);

    const resNoFromPrint =
      receiptMainHtml.match(/Reservation\s*No\.?:\s*<\/b>\s*<\/td>\s*<td[^>]*>\s*<b>\s*([^<]+)/i)?.[1] ??
      "";
    const resNoFromDetail = detailHtml.match(/#\s*(R-\d+)/i)?.[1] ?? "";
    const rawNo = stripHtml(resNoFromDetail || resNoFromPrint || cleaned);
    const reservationNo = rawNo.startsWith("R-") ? rawNo : `R-${rawNo}`;

    const seats = [...receiptMainHtml.matchAll(/<td[^>]*class="[^"]*receipt-label-lg-en[^"]*"[^>]*>\s*<b>([^<]+)<\/b>/gi)]
      .map((m) => stripHtml(m[1]))
      .filter(Boolean);

    const primaryFromPrint =
      receiptMainHtml.match(
        /Contacting\s*number:\s*<\/b>\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/i
      )?.[1] ?? "";

    const primaryPhone = fields["phone number"] || stripHtml(primaryFromPrint);
    const secondaryPhone = fields["secondary number"] || "";
    const description = fields["description"] || "";
    const pickupAddress = fields["pickup address"] || "";
    const pickupNote = fields["additional requests"] || "";
    const routeKey = Object.keys(fields).find((k) => k.startsWith("route"));
    const direction = (routeKey ? fields[routeKey] : "") || "";
    const departure = fields["departure"] || "";
    const status = fields["status"] || "";

    const extraction = extractDriverPrintInfo({
      primaryPhone,
      secondaryPhone,
      description,
      pickupAddress,
      pickupNote,
    });

    return {
      ok: true,
      data: {
        obfuscatedId,
        reservationNo,
        direction,
        departure,
        status,
        seats,
        receiptMainHtml,
        extraction,
      },
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? error.message : "Failed to load BookMeBus print data.",
    };
  }
}

interface BmbBoardingRawCell extends BmbSeatCell {
  reservation_status?: string | null;
  reservation_number?: string | number | null;
  reservation_token?: string | null;
  related_seats?: string | null;
  name?: string | null;
  readable_nationality?: string | null;
  contact_phone?: string | null;
  secondary_contact_phone?: string | null;
  contact_email?: string | null;
  reservation_issuer?: string | null;
  reservation_ticket_type?: string | null;
  reservation_agency_name?: string | null;
  reservation_pickup_address?: string | null;
  reservation_pickup_note?: string | null;
  reservation_description?: string | null;
  reservation_journey_code?: string | null;
  reservation_created_at?: string | null;
  reference_code?: string | null;
  reservation_is_request_pickup?: boolean | number | string | null;
  is_next_stop_transfer?: boolean | null;
  amount?: number | string | null;
}

function formatBoardingTimestamp(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const datePart = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Phnom_Penh",
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(parsed);
      const timePart = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Phnom_Penh",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(parsed);
      return `${datePart}, ${timePart}`;
    }
  }
  return trimmed;
}

interface BmbBoardingCrew {
  name?: string | null;
  contact_number?: string | null;
  crew_type?: string | null;
}

interface BmbBoardingLayoutResponse {
  attributes?: {
    stop_times?: Array<{
      id: number;
      is_last_stop?: boolean | null;
      stop?: { id?: number; name?: string };
      layouts?: Record<string, Array<Array<BmbBoardingRawCell | null>>>;
    }>;
    layouts?: Record<string, Record<string, Array<Array<BmbBoardingRawCell | null>>>>;
    trip_check_in?: {
      plate_number?: string | null;
      state?: string | null;
      driver_name?: string | null;
      driver_phone?: string | null;
      crews?: BmbBoardingCrew[] | null;
    } | null;
  };
}

function extractDriverSummary(
  tripCheckIn: NonNullable<BmbBoardingLayoutResponse["attributes"]>["trip_check_in"]
): string {
  if (!tripCheckIn) return "";
  const crews = Array.isArray(tripCheckIn.crews) ? tripCheckIn.crews : [];
  const driver =
    crews.find((c) => /driver/i.test(String(c?.crew_type ?? "")) && (c?.name || c?.contact_number)) ??
    crews.find((c) => c?.name || c?.contact_number);
  const name = String(driver?.name ?? tripCheckIn.driver_name ?? "").trim();
  const phone = String(driver?.contact_number ?? tripCheckIn.driver_phone ?? "").trim();
  if (name && phone) return `${name} (${phone})`;
  return name || phone;
}

function toIsoDateFromBookMeBusDate(bookmebusDate: string): string {
  const m = bookmebusDate.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return "";
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function extractSeatGridAndVehicle(
  layoutJson: BmbBoardingLayoutResponse,
  fromStopId: number
): {
  vehicleType: string;
  grid: Array<Array<BmbBoardingRawCell | null>>;
} {
  const topLayouts = layoutJson.attributes?.layouts;
  const stopTimes = layoutJson.attributes?.stop_times ?? [];

  const stopTimeMatch =
    stopTimes.find((st) => st.stop?.id === fromStopId && st.layouts && !st.is_last_stop) ??
    stopTimes.find((st) => st.layouts && Object.keys(st.layouts).length > 0 && !st.is_last_stop);

  const cellByLabel = new Map<string, BmbBoardingRawCell>();
  if (stopTimeMatch?.layouts) {
    for (const rows of Object.values(stopTimeMatch.layouts)) {
      for (const row of rows) {
        for (const cell of row) {
          if (cell?.label) {
            cellByLabel.set(cell.label.trim(), cell);
          }
        }
      }
    }
  }

  let primaryVehicle = "";
  let primaryGrid: Array<Array<BmbBoardingRawCell | null>> = [];

  if (topLayouts && Object.keys(topLayouts).length > 0) {
    const stopLayouts =
      topLayouts[String(fromStopId)] ?? topLayouts[Object.keys(topLayouts)[0]];
    if (stopLayouts && Object.keys(stopLayouts).length > 0) {
      primaryVehicle = Object.keys(stopLayouts)[0];
      primaryGrid = stopLayouts[primaryVehicle] ?? [];
    }
  }

  if (primaryGrid.length === 0 && stopTimeMatch?.layouts) {
    const vehKeys = Object.keys(stopTimeMatch.layouts);
    if (vehKeys.length > 0) {
      primaryVehicle = vehKeys[0];
      primaryGrid = stopTimeMatch.layouts[primaryVehicle] ?? [];
    }
  }

  const mergedGrid = primaryGrid.map((row) =>
    row.map((cell) => {
      if (!cell || !cell.label) return cell;
      const fromStopTime = cellByLabel.get(cell.label.trim());
      if (!fromStopTime) return cell;
      return { ...fromStopTime, ...cell };
    })
  );

  return {
    vehicleType: primaryVehicle || "VIP VAN",
    grid: mergedGrid,
  };
}

function mapRawCellToBoardingSeat(
  cell: BmbBoardingRawCell,
  rowIndex: number,
  colIndex: number
): BoardingSeatData {
  const label = String(cell.label ?? "").trim();
  const rawStatus = Number(cell.status ?? 0);
  const resStatusRaw = String(cell.reservation_status ?? "").trim().toLowerCase();
  const reservationNumber = String(cell.reservation_number ?? "")
    .trim()
    .replace(/^R-/i, "");

  let status: BoardingSeatStatus = "blank";
  if (rawStatus === 0 && !reservationNumber) {
    status = "blank";
  } else if (resStatusRaw.includes("hold") || rawStatus === 2) {
    status = "on_hold";
  } else if (resStatusRaw.includes("paid") || rawStatus === 1 || Boolean(reservationNumber)) {
    status = "paid";
  } else {
    status = "blocked";
  }

  const natRaw = String(cell.readable_nationality ?? cell.nationality ?? "").trim();
  const natCode = !natRaw
    ? ""
    : /cambodia|khmer|^k$/i.test(natRaw)
      ? "K"
      : "F";

  const genRaw = String(cell.gender ?? "").trim();
  const genCode = !genRaw
    ? ""
    : /^f|female/i.test(genRaw)
      ? "F"
      : /^m|male/i.test(genRaw)
        ? "M"
        : "";

  const reservationBadgeCode = reservationNumber
    ? [reservationNumber, natCode, genCode].filter(Boolean).join("-")
    : "";

  const ticketTypeRaw = String(cell.reservation_ticket_type ?? "").trim();
  const agencyNameRaw = String(cell.reservation_agency_name ?? "").trim();
  const ticketType =
    agencyNameRaw &&
    ticketTypeRaw &&
    !ticketTypeRaw.toLowerCase().includes(agencyNameRaw.toLowerCase())
      ? `${ticketTypeRaw} (${agencyNameRaw})`
      : ticketTypeRaw || agencyNameRaw;

  const channelBadge =
    status === "blank"
      ? ""
      : /online/i.test(ticketTypeRaw)
        ? "Online"
        : Boolean(agencyNameRaw) || /agency|api/i.test(ticketTypeRaw)
          ? "Agency"
          : "Direct";

  const bmbLegBadge =
    status === "blank"
      ? ""
      : cell.is_next_stop_transfer
        ? "Transfer"
        : "Direct";

  const referenceCode = String(cell.reference_code ?? "").trim();
  const isRequestPickup =
    cell.reservation_is_request_pickup === true ||
    cell.reservation_is_request_pickup === 1 ||
    cell.reservation_is_request_pickup === "1" ||
    cell.reservation_is_request_pickup === "true";
  const fare = cell.fare != null && String(cell.fare).trim() !== "" ? String(cell.fare).trim() : "";
  const amount =
    cell.amount != null && String(cell.amount).trim() !== "" ? String(cell.amount).trim() : "";

  const token = String(cell.reservation_token ?? "").trim();
  const reservationUrl = token
    ? `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${encodeURIComponent(token)}?cur_code=usd`
    : reservationNumber
      ? `${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd&query_param=${encodeURIComponent(
          reservationNumber
        )}`
      : "";

  const passengerName = String(cell.name ?? "").trim();
  const phone = String(cell.contact_phone ?? "").trim();
  const secondaryPhone = String(cell.secondary_contact_phone ?? "").trim();
  const email = String(cell.contact_email ?? "").trim();
  const issuer = String(cell.reservation_issuer ?? "").trim();
  const createdAt = formatBoardingTimestamp(String(cell.reservation_created_at ?? ""));
  const description = String(cell.reservation_description ?? "").trim();
  const pickupAddress = String(cell.reservation_pickup_address ?? "").trim();
  const pickupNote = String(cell.reservation_pickup_note ?? "").trim();
  const direction = String(cell.reservation_journey_code ?? "").trim();
  const relatedSeats = String(cell.related_seats ?? "").trim();
  const reservationStatusText =
    resStatusRaw || (status === "paid" ? "paid" : status === "on_hold" ? "on_hold" : "");

  const fingerprint = [
    status,
    reservationNumber,
    passengerName,
    phone,
    description,
    pickupAddress,
    pickupNote,
    reservationStatusText,
  ].join("|");

  return {
    label,
    rowIndex,
    colIndex,
    status,
    rawStatus,
    reservationNumber,
    reservationBadgeCode,
    channelBadge,
    bmbLegBadge,
    referenceCode,
    isRequestPickup,
    fare,
    amount,
    reservationUrl,
    passengerName,
    gender: genRaw,
    nationality: natRaw,
    phone,
    secondaryPhone,
    email,
    issuer,
    createdAt,
    ticketType,
    description,
    pickupAddress,
    pickupNote,
    direction,
    reservationStatusText,
    relatedSeats,
    fingerprint,
  };
}

function parseDepartureMinutes(timeStr: string): number {
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return 9999;
  let hour = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "PM") hour += 12;
  return hour * 60 + Number(m[2]);
}

function getTomorrowBookMeBusDate(todayIso: string): string {
  const [y, m, d] = todayIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + 1));
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = dt.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function mapRawTripsToBoardingOptions(rawTrips: BmbTripResult[]): BoardingTripOption[] {
  return rawTrips
    .map((trip): BoardingTripOption | null => {
      const attrs = trip.attributes;
      if (!attrs) return null;
      const stopTimes = attrs.stop_times ?? [];
      const tId = Number(attrs.trip_id ?? trip.id);
      const fStop = Number(attrs.from_stop_id ?? stopTimes[0]?.stop_id ?? stopTimes[0]?.stop?.id);
      const tStop = Number(
        attrs.to_stop_id ??
          stopTimes[stopTimes.length - 1]?.stop_id ??
          stopTimes[stopTimes.length - 1]?.stop?.id
      );
      if (!Number.isFinite(tId) || !Number.isFinite(fStop) || !Number.isFinite(tStop)) {
        return null;
      }
      return {
        tripId: tId,
        fromStopId: fStop,
        toStopId: tStop,
        departureTime: getTripDepartureTime(trip) || "—",
        vehicleName: attrs.vehicle_type?.name || "VIP VAN",
        departureOver: Boolean(attrs.departure_over),
        serviceAvailable: attrs.service_available !== false,
      };
    })
    .filter((t): t is BoardingTripOption => t !== null);
}

/**
 * Fetches live BookMeBus trips and 2D seat layout for a route/date/departure (for Tablet Boarding Sheet).
 * Retains departed trips and occupied seat snapshots for the current calendar month (Asia/Phnom_Penh)
 * and erases finished months automatically.
 */
export async function fetchBookMeBusBoardingGrid(params: {
  originId: number;
  destinationId: number;
  bookmebusDate: string;
  tripId?: number | null;
  departureTime?: string | null;
  deviceId?: string | null;
}): Promise<BoardingGridResponse> {
  const { originId, destinationId, bookmebusDate, tripId, departureTime, deviceId } = params;
  const isoDate = toIsoDateFromBookMeBusDate(bookmebusDate);
  const originName = getBookMeBusLocationName(originId);
  const destinationName = getBookMeBusLocationName(destinationId);
  const sellTicketsUrl = buildBookMeBusSellTicketsUrl(bookmebusDate, originId, destinationId);
  const fetchedAt = new Date().toISOString();

  const emptyResponse = (
    authenticated: boolean,
    ok: boolean,
    message?: string
  ): BoardingGridResponse => ({
    ok,
    authenticated,
    message,
    originId,
    destinationId,
    originName,
    destinationName,
    bookmebusDate,
    isoDate,
    trips: [],
    selectedTrip: null,
    vehicleType: "VIP VAN",
    plateNumber: "",
    driverSummary: "",
    checkInState: "",
    rows: 0,
    cols: 4,
    cells: [],
    sellTicketsUrl,
    departureListUrl: sellTicketsUrl,
    fetchedAt,
  });

  if (!isoDate) {
    return emptyResponse(true, false, "Invalid date format (expected DD/MM/YYYY).");
  }

  await ensureMonthlyBoardingCleanup();
  const currentYearMonth = getCurrentPhnomPenhYearMonth();
  const todayIso = getCurrentPhnomPenhIsoDate();
  const nowMinutes = getCurrentPhnomPenhMinutes();
  const requestedYearMonth = isoDate.slice(0, 7);

  if (requestedYearMonth < currentYearMonth) {
    return emptyResponse(
      true,
      true,
      `Boarding lists for ${requestedYearMonth} were erased at month-end. Saved sheets are kept for ${currentYearMonth}.`
    );
  }

  const isPastOrToday = isoDate <= todayIso;
  const isPastDay = isoDate < todayIso;

  const tryBuildSnapshotResponse = async (
    tripsList: BoardingTripOption[],
    chosenTrip: BoardingTripOption | null,
    authenticated: boolean
  ): Promise<BoardingGridResponse | null> => {
    if (!chosenTrip) return null;
    const snapKey = `bmb:${isoDate}:${originId}:${destinationId}:${chosenTrip.tripId}`;
    const snap = await getBoardingGridSnapshot(snapKey);
    if (!snap) return null;
    return {
      ok: true,
      authenticated,
      originId,
      destinationId,
      originName,
      destinationName,
      bookmebusDate,
      isoDate,
      trips: tripsList,
      selectedTrip: chosenTrip,
      vehicleType: snap.vehicleType || chosenTrip.vehicleName || "VIP VAN",
      plateNumber: snap.plateNumber,
      driverSummary: snap.driverSummary,
      checkInState: snap.checkInState,
      rows: snap.rows,
      cols: snap.cols,
      cells: snap.cells,
      sellTicketsUrl,
      departureListUrl: `${BOOKMEBUS_BASE_URL}/en/admin/reservation_departure_lists?trip_id=${chosenTrip.tripId}&from_stop_id=${chosenTrip.fromStopId}&to_stop_id=${chosenTrip.toStopId}&on_date=${isoDate}&cur_code=usd`,
      fetchedAt,
    };
  };

  const selectTripFromList = (list: BoardingTripOption[]): BoardingTripOption | null => {
    if (list.length === 0) return null;
    const normalizedHintTime = departureTime ? normalizeDepartureTime(departureTime) : "";
    return (
      (tripId ? list.find((t) => t.tripId === tripId) : undefined) ??
      (normalizedHintTime ? list.find((t) => t.departureTime === normalizedHintTime) : undefined) ??
      list.find((t) => !t.departureOver && t.serviceAvailable) ??
      list[list.length - 1] ??
      list[0]
    );
  };

  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;
  const auth = await ensureSession(deviceId);
  if (!auth.ok) {
    if (isPastOrToday) {
      const savedDayTrips = await getSavedDayTrips(isoDate, originId, destinationId);
      const fallbackTrip = selectTripFromList(savedDayTrips);
      const snapRes = await tryBuildSnapshotResponse(savedDayTrips, fallbackTrip, false);
      if (snapRes) return snapRes;
    }
    return emptyResponse(false, false, auth.message);
  }

  let session = auth.session;

  try {
    const tripsUrl = `${BOOKMEBUS_BASE_URL}/admin/lite_trip_availabilities.json?on_date=${encodeURIComponent(
      bookmebusDate
    )}&origin_id=${originId}&destination_id=${destinationId}&cur_code=usd&round_trip=false`;

    let tripsRes = await fetch(tripsUrl, {
      headers: {
        Cookie: cookieHeader(session.cookies),
        Accept: "application/json",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });

    if (isAuthRedirectOrDenied(tripsRes)) {
      clearCachedSession(scopeKey);
      const refreshed = await refreshSessionOrRelogin(session, deviceId);
      if (!refreshed.ok) {
        if (isPastOrToday) {
          const savedDayTrips = await getSavedDayTrips(isoDate, originId, destinationId);
          const snapRes = await tryBuildSnapshotResponse(
            savedDayTrips,
            selectTripFromList(savedDayTrips),
            false
          );
          if (snapRes) return snapRes;
        }
        return emptyResponse(false, false, refreshed.message);
      }
      session = refreshed.session;
      tripsRes = await fetch(tripsUrl, {
        headers: {
          Cookie: cookieHeader(session.cookies),
          Accept: "application/json",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(12000),
      });
    }

    let liveTrips: BoardingTripOption[] = [];
    if (tripsRes.ok) {
      const tripsRaw = (await tripsRes.json()) as BmbTripResult[] | { data?: BmbTripResult[] };
      const rawTrips = Array.isArray(tripsRaw) ? tripsRaw : (tripsRaw.data ?? []);
      liveTrips = mapRawTripsToBoardingOptions(rawTrips);
    } else if (!isPastOrToday) {
      return emptyResponse(true, false, `Failed to load BookMeBus trips (HTTP ${tripsRes.status}).`);
    }

    let trips: BoardingTripOption[] = [];
    if (isPastOrToday) {
      const savedDayTrips = await getSavedDayTrips(isoDate, originId, destinationId);
      let templateTrips = await getCachedRouteTemplateTrips(
        currentYearMonth,
        originId,
        destinationId
      );
      if (!templateTrips) {
        const tomorrowDate = getTomorrowBookMeBusDate(todayIso);
        const templateUrl = `${BOOKMEBUS_BASE_URL}/admin/lite_trip_availabilities.json?on_date=${encodeURIComponent(
          tomorrowDate
        )}&origin_id=${originId}&destination_id=${destinationId}&cur_code=usd&round_trip=false`;
        try {
          const templateRes = await fetch(templateUrl, {
            headers: {
              Cookie: cookieHeader(session.cookies),
              Accept: "application/json",
            },
            redirect: "manual",
            signal: AbortSignal.timeout(10000),
          });
          if (templateRes.ok) {
            const templateRaw = (await templateRes.json()) as
              | BmbTripResult[]
              | { data?: BmbTripResult[] };
            const rawTpl = Array.isArray(templateRaw) ? templateRaw : (templateRaw.data ?? []);
            const mappedTpl = mapRawTripsToBoardingOptions(rawTpl);
            if (mappedTpl.length > 0) {
              templateTrips = mappedTpl;
              await saveRouteTemplateTrips(currentYearMonth, originId, destinationId, mappedTpl);
            }
          }
        } catch {
          // ignore template fetch failures and use savedDayTrips + liveTrips
        }
      }

      const mergedById = new Map<number, BoardingTripOption>();
      for (const t of templateTrips ?? []) {
        mergedById.set(t.tripId, { ...t, departureOver: true });
      }
      for (const t of savedDayTrips) {
        const depMins = parseDepartureMinutes(t.departureTime);
        mergedById.set(t.tripId, {
          ...t,
          departureOver: isPastDay || t.departureOver || (isoDate === todayIso && depMins <= nowMinutes),
        });
      }
      for (const t of liveTrips) {
        const depMins = parseDepartureMinutes(t.departureTime);
        mergedById.set(t.tripId, {
          ...t,
          departureOver: isPastDay || t.departureOver || (isoDate === todayIso && depMins <= nowMinutes),
        });
      }

      trips = Array.from(mergedById.values()).sort(
        (a, b) => parseDepartureMinutes(a.departureTime) - parseDepartureMinutes(b.departureTime)
      );
      if (trips.length > 0) {
        await saveDayTripsIfChanged(isoDate, originId, destinationId, trips);
      }
    } else {
      trips = [...liveTrips].sort(
        (a, b) => parseDepartureMinutes(a.departureTime) - parseDepartureMinutes(b.departureTime)
      );
    }

    if (trips.length === 0) {
      return emptyResponse(
        true,
        true,
        `No departures found on ${bookmebusDate} for ${originName} → ${destinationName}.`
      );
    }

    const selectedTrip = selectTripFromList(trips)!;
    const sheetKey = `bmb:${isoDate}:${originId}:${destinationId}:${selectedTrip.tripId}`;
    const isDeparted =
      isPastDay ||
      selectedTrip.departureOver ||
      (isoDate === todayIso && parseDepartureMinutes(selectedTrip.departureTime) <= nowMinutes);

    const layoutUrl = `${BOOKMEBUS_BASE_URL}/admin/seat_layouts.json?trip_id=${selectedTrip.tripId}&from_stop_id=${selectedTrip.fromStopId}&to_stop_id=${selectedTrip.toStopId}&on_date=${isoDate}&show_all_stops=true&trip_check_in=1`;

    let layoutRes = await fetch(layoutUrl, {
      headers: {
        Cookie: cookieHeader(session.cookies),
        Accept: "application/json, text/javascript, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(12000),
    });

    if (isAuthRedirectOrDenied(layoutRes)) {
      clearCachedSession(scopeKey);
      const refreshed = await refreshSessionOrRelogin(session, deviceId);
      if (!refreshed.ok) {
        const snapRes = await tryBuildSnapshotResponse(trips, selectedTrip, false);
        if (snapRes) return snapRes;
        return emptyResponse(false, false, refreshed.message);
      }
      session = refreshed.session;
      layoutRes = await fetch(layoutUrl, {
        headers: {
          Cookie: cookieHeader(session.cookies),
          Accept: "application/json, text/javascript, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(12000),
      });
    }

    if (!layoutRes.ok) {
      const snapRes = await tryBuildSnapshotResponse(trips, selectedTrip, true);
      if (snapRes) return snapRes;
      return {
        ...emptyResponse(
          true,
          false,
          `Failed to load seat layout (HTTP ${layoutRes.status}).`
        ),
        trips,
        selectedTrip,
      };
    }

    const layoutJson = (await layoutRes.json()) as BmbBoardingLayoutResponse;
    const { vehicleType, grid } = extractSeatGridAndVehicle(layoutJson, selectedTrip.fromStopId);
    const maxCols = grid.reduce((max, row) => Math.max(max, row.length), 0) || 4;

    const cells: Array<Array<BoardingSeatData | null>> = grid.map((row, rowIndex) => {
      const padded = [...row];
      while (padded.length < maxCols) {
        padded.push(null);
      }
      return padded.map((cell, colIndex) => {
        if (!cell || !cell.label || !String(cell.label).trim()) return null;
        return mapRawCellToBoardingSeat(cell, rowIndex, colIndex);
      });
    });

    const departureListUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservation_departure_lists?trip_id=${selectedTrip.tripId}&from_stop_id=${selectedTrip.fromStopId}&to_stop_id=${selectedTrip.toStopId}&on_date=${isoDate}&cur_code=usd`;

    const liveGrid: BoardingGridResponse = {
      ok: true,
      authenticated: true,
      originId,
      destinationId,
      originName,
      destinationName,
      bookmebusDate,
      isoDate,
      trips,
      selectedTrip,
      vehicleType: vehicleType || selectedTrip.vehicleName,
      plateNumber: String(layoutJson.attributes?.trip_check_in?.plate_number ?? "").trim(),
      driverSummary: extractDriverSummary(layoutJson.attributes?.trip_check_in),
      checkInState: String(layoutJson.attributes?.trip_check_in?.state ?? "").trim(),
      rows: cells.length,
      cols: maxCols,
      cells,
      sellTicketsUrl,
      departureListUrl,
      fetchedAt,
    };

    let finalGrid = liveGrid;
    if (isDeparted) {
      const snapshot = await getBoardingGridSnapshot(sheetKey);
      if (snapshot) {
        finalGrid = mergeDepartedGridWithSnapshot(liveGrid, snapshot);
      }
    }

    await saveBoardingGridSnapshotIfChanged(sheetKey, finalGrid).catch(() => undefined);
    return finalGrid;
  } catch (error) {
    if (isPastOrToday) {
      const savedDayTrips = await getSavedDayTrips(isoDate, originId, destinationId).catch(() => []);
      const snapRes = await tryBuildSnapshotResponse(
        savedDayTrips,
        selectTripFromList(savedDayTrips),
        true
      ).catch(() => null);
      if (snapRes) return snapRes;
    }
    return emptyResponse(
      true,
      false,
      error instanceof Error ? error.message : "Failed to load BookMeBus boarding sheet."
    );
  }
}


/**
 * Read-only HTTP context for other modules (Agency Report) that need authenticated
 * BookMeBus admin requests. Does not change any existing behavior.
 */
export async function getBookMeBusHttpContext(deviceId?: string | null): Promise<
  | {
      ok: true;
      baseUrl: string;
      getCookie: () => string;
      refresh: () => Promise<boolean>;
    }
  | { ok: false; message: string }
> {
  const auth = await ensureSession(deviceId);
  if (!auth.ok) return { ok: false, message: auth.message };
  let session = auth.session;
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;
  return {
    ok: true,
    baseUrl: BOOKMEBUS_BASE_URL,
    getCookie: () => cookieHeader(session.cookies),
    refresh: async () => {
      clearCachedSession(scopeKey);
      const refreshed = await refreshSessionOrRelogin(session, deviceId);
      if (!refreshed.ok) return false;
      session = refreshed.session;
      return true;
    },
  };
}