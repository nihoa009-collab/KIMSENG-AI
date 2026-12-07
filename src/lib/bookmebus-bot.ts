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
import { buildBookMeBusSellTicketsUrl, classifyPhone } from "@/lib/bookmebus-parser";
import { deleteAppState, getAppState, isDatabaseConfigured, setAppState } from "@/lib/db";
import { extractDriverPrintInfo, type BookMeBusPrintData } from "@/lib/driver-print";
import { normalizeDepartureTime } from "@/lib/parser";
import type { BookingStatus, ExecutionOptions } from "@/types/booking";
import type {
  BookMeBusAuthStatus,
  BookMeBusQueueItem,
  LiveBookMeBusTransaction,
} from "@/types/bookmebus";

const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const AUTH_DIR = path.join(BASE_RUNTIME_DIR, ".playwright-auth");
const BMB_USER_DATA_DIR = path.join(AUTH_DIR, "bookmebus-user-data");
const BMB_SESSION_PATH = path.join(AUTH_DIR, "bookmebus-session.json");
const BMB_CREDENTIALS_PATH = path.join(AUTH_DIR, "bookmebus-credentials.json");

const DB_BMB_SESSION_KEY = "bookmebus_session";
const DB_BMB_CREDENTIALS_KEY = "bookmebus_credentials";

interface BookMeBusSessionData {
  cookies: Record<string, string>;
  csrfToken: string;
  username: string;
  savedAt: string;
}

interface WarmBmbBrowser {
  context: BrowserContext;
  page: Page;
}

const BMB_SESSION_CACHE_TTL_MS = 60_000;

const globalForBmb = globalThis as typeof globalThis & {
  __bmbLock?: Promise<unknown>;
  __bmbWarmBrowser?: WarmBmbBrowser;
  __bmbSessionCache?: { session: BookMeBusSessionData; fetchedAt: number };
};

function isAuthRedirectOrDenied(res: Response): boolean {
  const loc = res.headers.get("location") ?? "";
  return (
    (res.status >= 300 && res.status < 400 && loc.includes("/sessions/new")) ||
    res.status === 401 ||
    res.status === 403
  );
}

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const current = globalForBmb.__bmbLock ?? Promise.resolve();
  const next = current.then(task, task);
  globalForBmb.__bmbLock = next.catch(() => undefined);
  return next;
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

async function saveSession(session: BookMeBusSessionData): Promise<void> {
  globalForBmb.__bmbSessionCache = { session, fetchedAt: Date.now() };
  if (isDatabaseConfigured()) {
    await setAppState(DB_BMB_SESSION_KEY, session);
    return;
  }
  await fs.mkdir(AUTH_DIR, { recursive: true });
  await fs.writeFile(BMB_SESSION_PATH, JSON.stringify(session, null, 2), "utf8");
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

async function readSession(): Promise<BookMeBusSessionData | null> {
  const cached = globalForBmb.__bmbSessionCache;
  if (cached && Date.now() - cached.fetchedAt < BMB_SESSION_CACHE_TTL_MS) {
    return cached.session;
  }

  let session: BookMeBusSessionData | null = null;
  if (isDatabaseConfigured()) {
    try {
      const parsed = await getAppState<Partial<BookMeBusSessionData>>(DB_BMB_SESSION_KEY);
      session = sanitizeBmbSession(parsed);
    } catch {
      return null;
    }
  } else {
    try {
      const raw = await fs.readFile(BMB_SESSION_PATH, "utf8");
      session = sanitizeBmbSession(JSON.parse(raw) as Partial<BookMeBusSessionData>);
    } catch {
      return null;
    }
  }

  if (session) {
    globalForBmb.__bmbSessionCache = { session, fetchedAt: Date.now() };
  }
  return session;
}

async function readSavedBookMeBusCredentialsOnly(): Promise<{
  username: string;
  password: string;
} | null> {
  if (isDatabaseConfigured()) {
    try {
      const parsed = await getAppState<{ username?: string; password?: string }>(
        DB_BMB_CREDENTIALS_KEY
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
    const raw = await fs.readFile(BMB_CREDENTIALS_PATH, "utf8");
    const parsed = JSON.parse(raw) as { username?: string; password?: string };
    if (parsed.username?.trim() && parsed.password) {
      return { username: parsed.username.trim(), password: parsed.password };
    }
  } catch {
    return null;
  }
  return null;
}

export async function readStoredBookMeBusCredentials(): Promise<{
  username: string;
  password: string;
} | null> {
  const saved = await readSavedBookMeBusCredentialsOnly();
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
  password: string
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
    await saveSession(session);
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

async function ensureSession(): Promise<
  { ok: true; session: BookMeBusSessionData } | { ok: false; message: string }
> {
  const existing = await readSession();
  if (existing) {
    return { ok: true, session: existing };
  }
  const creds = await readStoredBookMeBusCredentials();
  if (!creds) {
    return {
      ok: false,
      message: "Not logged into BookMeBus. Click 'Login / Connect BookMeBus' first.",
    };
  }
  return authenticateViaHttp(creds.username, creds.password);
}

async function refreshSessionOrRelogin(
  session: BookMeBusSessionData
): Promise<{ ok: true; session: BookMeBusSessionData } | { ok: false; message: string }> {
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
    await saveSession(next);
    return { ok: true, session: next };
  }

  if (loc.includes("/sessions/new")) {
    globalForBmb.__bmbSessionCache = undefined;
    const creds = await readStoredBookMeBusCredentials();
    if (!creds) {
      return {
        ok: false,
        message: "BookMeBus session expired. Please log in again.",
      };
    }
    return authenticateViaHttp(creds.username, creds.password);
  }

  return { ok: true, session };
}

export async function getBookMeBusAuthStatus(): Promise<BookMeBusAuthStatus> {
  const hasEnvCredentials = Boolean(
    process.env.BOOKMEBUS_USERNAME?.trim() && process.env.BOOKMEBUS_PASSWORD?.trim()
  );

  const [savedCreds, sess] = await Promise.all([
    readSavedBookMeBusCredentialsOnly(),
    readSession(),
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
  rememberCredentials = true
): Promise<{ authenticated: boolean; message: string }> {
  if (!username.trim() || !password) {
    return {
      authenticated: false,
      message: "Please enter both username and password.",
    };
  }

  return runExclusive(async () => {
    const res = await authenticateViaHttp(username, password);
    if (!res.ok) {
      return { authenticated: false, message: res.message };
    }

    if (isDatabaseConfigured()) {
      if (rememberCredentials) {
        await setAppState(DB_BMB_CREDENTIALS_KEY, {
          username: username.trim(),
          password,
        });
      } else {
        await deleteAppState(DB_BMB_CREDENTIALS_KEY).catch(() => undefined);
      }
    } else if (rememberCredentials) {
      await fs.mkdir(AUTH_DIR, { recursive: true });
      await fs.writeFile(
        BMB_CREDENTIALS_PATH,
        JSON.stringify({ username: username.trim(), password }, null, 2),
        "utf8"
      );
    } else {
      await fs.rm(BMB_CREDENTIALS_PATH, { force: true }).catch(() => undefined);
    }

    return {
      authenticated: true,
      message: `Connected to BookMeBus as ${username.trim()}.`,
    };
  });
}

export async function disconnectBookMeBusSession(): Promise<void> {
  globalForBmb.__bmbSessionCache = undefined;
  return runExclusive(async () => {
    if (globalForBmb.__bmbWarmBrowser) {
      const ctx = globalForBmb.__bmbWarmBrowser.context;
      globalForBmb.__bmbWarmBrowser = undefined;
      await ctx.close().catch(() => undefined);
    }
    if (isDatabaseConfigured()) {
      await Promise.all([
        deleteAppState(DB_BMB_SESSION_KEY).catch(() => undefined),
        deleteAppState(DB_BMB_CREDENTIALS_KEY).catch(() => undefined),
      ]);
    }
    await fs.rm(BMB_SESSION_PATH, { force: true }).catch(() => undefined);
    await fs.rm(BMB_CREDENTIALS_PATH, { force: true }).catch(() => undefined);
    await fs.rm(BMB_USER_DATA_DIR, { recursive: true, force: true }).catch(() => undefined);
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
  };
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

    results.push({
      obfuscatedId,
      reservationNo: reservationNo.startsWith("R-") ? reservationNo : `R-${reservationNo}`,
      amount: stripHtml(cells[1] ?? ""),
      trip: stripHtml(cells[2] ?? ""),
      depart: stripHtml(cells[3] ?? ""),
      seats: stripHtml(cells[4] ?? ""),
      contact: stripHtml(cells[6] ?? ""),
      ticketType: stripHtml(cells[7] ?? ""),
      issuer: stripHtml(cells[8] ?? ""),
      status: stripHtml(cells[10] ?? ""),
      issuedAt: stripHtml(cells[11] ?? ""),
      detailUrl,
    });
  }

  return results;
}

/**
 * Fetches live BookMeBus reservations from /en/admin/reservations.
 */
export async function fetchLiveBookMeBusTransactions(): Promise<{
  ok: boolean;
  transactions: LiveBookMeBusTransaction[];
  message?: string;
}> {
  const auth = await ensureSession();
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
      const relogin = await refreshSessionOrRelogin(activeSession);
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
  newPhone: string
): Promise<{ ok: boolean; error?: string }> {
  const editUrl = `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}/edit?cur_code=usd`;
  const editRes = await fetch(editUrl, {
    headers: { Cookie: cookieHeader(session.cookies) },
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });

  if (!editRes.ok) {
    return { ok: false, error: `Failed to load edit page (HTTP ${editRes.status}).` };
  }

  const html = await editRes.text();
  const formMatch = html.match(/<form[^>]*name="save-edit-reservation"[\s\S]*?<\/form>/i);
  if (!formMatch) {
    return { ok: false, error: "Could not locate save-edit-reservation form." };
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
    : `/en/admin/reservations/${obfuscatedId}?cur_code=usd`;
  const postUrl = actionPath.startsWith("http")
    ? actionPath
    : `${BOOKMEBUS_BASE_URL}${actionPath}`;

  const payload = new URLSearchParams({
    utf8: getInputVal("utf8") || "✓",
    _method: getInputVal("_method") || "put",
    authenticity_token: getInputVal("authenticity_token") || extractCsrfFromHtml(html),
    contact_phone: newPhone,
    secondary_contact_phone: getInputVal("secondary_contact_phone"),
    contact_email: getInputVal("contact_email"),
    description: getTextareaVal("description"),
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
    signal: AbortSignal.timeout(12000),
  });

  if (updateRes.status >= 400) {
    return { ok: false, error: `Update phone failed (HTTP ${updateRes.status}).` };
  }

  return { ok: true };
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
  startedAt: number
): Promise<BookMeBusExecutionResult> {
  const auth = await ensureSession();
  if (!auth.ok) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: auth.message,
    };
  }

  let session = auth.session;
  if (!session.csrfToken) {
    const refreshed = await refreshSessionOrRelogin(session);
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
    globalForBmb.__bmbSessionCache = undefined;
    const refreshed = await refreshSessionOrRelogin(session);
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

  const layoutUrl = `${BOOKMEBUS_BASE_URL}/admin/seat_layouts.json?trip_id=${tripId}&from_stop_id=${fromStopId}&to_stop_id=${toStopId}&on_date=${item.isoDate}&show_all_stops=true`;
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
    globalForBmb.__bmbSessionCache = undefined;
    const refreshed = await refreshSessionOrRelogin(session);
    if (!refreshed.ok) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        matchedScheduleText,
        message: refreshed.message,
      };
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
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      message: `Failed to fetch seat layout (HTTP ${layoutRes.status}).`,
    };
  }

  const layoutJson = (await layoutRes.json()) as BmbSeatLayoutResponse;
  const layoutStops = layoutJson.attributes?.stop_times ?? [];

  const reservedSeats: Record<string, BmbSeatCell[]> = {};
  const legsWithSeats = layoutStops.filter(
    (st) => st.layouts && Object.keys(st.layouts).length > 0 && !st.is_last_stop
  );

  for (const st of legsWithSeats) {
    const stopIdKey = String(st.stop?.id ?? "");
    if (!stopIdKey) continue;
    const stopSeatsMap = new Map<string, BmbSeatCell>();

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
      if (seatObj.status !== 0) {
        return {
          status: "conflict",
          durationMs: Date.now() - startedAt,
          matchedScheduleText,
          message: `Seat ${seatLabel} is already booked/held on ${st.stop?.name || "route"} (status ${seatObj.status}).`,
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

  const phoneInfo = classifyPhone(item.phoneRaw);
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
    globalForBmb.__bmbSessionCache = undefined;
    const refreshed = await refreshSessionOrRelogin(session);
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
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      message: `BookMeBus Hold rejected: ${
        typeof createJson.error === "string"
          ? createJson.error
          : JSON.stringify(createJson.error || createJson.message || `HTTP ${createRes.status}`)
      }`,
    };
  }

  const createdRes = createJson.data?.attributes?.reservations?.[0];
  let obfuscatedId = createdRes?.id ? String(createdRes.id) : "";
  let reservationNumber = createdRes?.number || createdRes?.code || "";
  if (reservationNumber && !reservationNumber.startsWith("R-")) {
    reservationNumber = `R-${reservationNumber}`;
  }

  if (!obfuscatedId) {
    const listCheck = await fetchLiveBookMeBusTransactions();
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

    const editResult = await editReservationPhoneHttp(
      session,
      obfuscatedId,
      item.normalizedPhone
    );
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
      message: `Held ${reservationNumber || ""} & updated foreign phone to ${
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

async function getWarmVisualPage(): Promise<Page> {
  const existing = globalForBmb.__bmbWarmBrowser;
  if (existing && !existing.page.isClosed()) {
    return existing.page;
  }
  if (process.env.VERCEL === "1") {
    throw new Error(
      "Show Browser Window mode is not available on Vercel Serverless. Uncheck 'Show Browser Window' to use fast REST API mode."
    );
  }
  await fs.mkdir(BMB_USER_DATA_DIR, { recursive: true });
  const playwrightModule = "playwright";
  const { chromium } = (await import(playwrightModule)) as typeof import("playwright");
  const context = await chromium.launchPersistentContext(BMB_USER_DATA_DIR, {
    headless: false,
    viewport: { width: 1360, height: 900 },
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const state: WarmBmbBrowser = { context, page };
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
  startedAt: number
): Promise<BookMeBusExecutionResult> {
  try {
    const page = await getWarmVisualPage();
    const targetUrl = buildBookMeBusSellTicketsUrl(
      item.bookmebusDate,
      item.fromId,
      item.toId
    );
    await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 20000 });

    if (page.url().includes("/sessions/new")) {
      const creds = await readStoredBookMeBusCredentials();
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
    const obfuscatedId = created?.id ? String(created.id) : "";
    const reservationNumber = created?.number ? `R-${created.number}` : "";

    if (item.isForeignPhone && obfuscatedId) {
      await page.goto(
        `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${obfuscatedId}/edit?cur_code=usd`,
        { waitUntil: "domcontentloaded", timeout: 15000 }
      );
      await page.locator('form[name="save-edit-reservation"] input[name="contact_phone"]').fill(
        item.normalizedPhone
      );
      await page.locator('form[name="save-edit-reservation"] button.btn.btn-primary').click();
      await page.waitForTimeout(800);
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

/**
 * Executes a BookMeBus Agency Hold booking (and foreign-phone edit if non-Cambodian number).
 */
export async function executeBookMeBusBooking(
  item: BookMeBusQueueItem,
  options: ExecutionOptions = {}
): Promise<BookMeBusExecutionResult> {
  const startedAt = Date.now();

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

  const dryRun = Boolean(options.dryRun);
  const headless = options.headless ?? true;

  if (headless) {
    return runExclusive(() => executeBookMeBusViaHttp(item, dryRun, startedAt));
  }

  return runExclusive(() => executeBookMeBusVisualPlaywright(item, dryRun, startedAt));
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
export async function fetchBookMeBusPrintData(idOrNumber: string): Promise<{
  ok: boolean;
  data?: BookMeBusPrintData;
  message?: string;
}> {
  const cleaned = idOrNumber.trim();
  if (!cleaned) {
    return { ok: false, message: "Reservation ID or number is required." };
  }

  const auth = await ensureSession();
  if (!auth.ok) {
    return { ok: false, message: auth.message };
  }

  const refreshed = await refreshSessionOrRelogin(auth.session);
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
        { headers, signal: AbortSignal.timeout(12000) }
      ),
      fetch(
        `${BOOKMEBUS_BASE_URL}/en/admin/reservations/${encodeURIComponent(
          obfuscatedId
        )}?cur_code=usd`,
        { headers, signal: AbortSignal.timeout(12000) }
      ),
    ]);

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
