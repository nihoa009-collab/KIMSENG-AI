import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { BrowserContext, Locator, Page } from "playwright";
import { KIMSENG_BASE_URL, getLocationName, resolveLocationId } from "@/constants/routes";
import { deleteAppState, getAppState, isDatabaseConfigured, setAppState } from "@/lib/db";
import { isValidDeviceId } from "@/lib/device-session";
import { normalizeDepartureTime } from "@/lib/parser";
import { buildKimsengTicketUrl } from "@/lib/utils";
import type {
  BookingQueueItem,
  BookingStatus,
  ExecutionOptions,
  LiveKimsengTransaction,
  SeatConflictInfo,
} from "@/types/booking";

const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const AUTH_DIR = path.join(BASE_RUNTIME_DIR, ".playwright-auth");
const ENV_SCOPE_KEY = "__env__";
const MAX_SESSION_CACHE_ENTRIES = 200;

function resolveDeviceScope(deviceId?: string | null): string | null {
  return isValidDeviceId(deviceId) ? deviceId : null;
}

function dbApiSessionKey(deviceId: string): string {
  return `kimseng_api_session:${deviceId}`;
}

function dbSessionMetaKey(deviceId: string): string {
  return `kimseng_session_meta:${deviceId}`;
}

function dbCredentialsKey(deviceId: string): string {
  return `kimseng_credentials:${deviceId}`;
}

function deviceAuthDir(deviceId: string): string {
  return path.join(AUTH_DIR, "devices", deviceId);
}

function deviceApiSessionPath(deviceId: string): string {
  return path.join(deviceAuthDir(deviceId), "api-session.json");
}

function deviceSessionMetaPath(deviceId: string): string {
  return path.join(deviceAuthDir(deviceId), "session-meta.json");
}

function deviceCredentialsPath(deviceId: string): string {
  return path.join(deviceAuthDir(deviceId), "credentials.json");
}

function deviceUserDataDir(scopeKey: string): string {
  return path.join(AUTH_DIR, "devices", scopeKey, "user-data");
}

const KIMSENG_COMMON_HEADERS = {
  "Content-Type": "application/json",
  "x-platform": "pos",
  "x-os-type": "web",
};

interface WarmBrowserState {
  context: BrowserContext;
  page: Page;
  headless: boolean;
  scopeKey: string;
}

interface ApiSessionData {
  accessToken: string;
  userId: number;
  defaultPhone: string;
  email: string;
  savedAt: string;
}

interface KimsengPriceChild {
  amount?: number;
  name?: string;
  priceId?: number;
}

interface KimsengPriceGroup {
  nationalId?: number;
  nationality?: { id?: number; name?: string };
  children?: KimsengPriceChild[];
}

interface KimsengScheduleListItem {
  id: number;
  name?: string;
  departureAt?: string;
  duration?: string;
  from?: number;
  availableSeats?: number;
  totalSeats?: number;
  vehicleType?: { id?: number; name?: string };
  prices?: KimsengPriceGroup[];
}

interface KimsengScheduleSeat {
  seatType?: number;
  status?: number;
  bookingId?: string | number;
  metadata?: {
    platform?: string;
    bookingType?: number;
    trxNo?: string;
  };
  passenger?: {
    name?: string;
    phoneNumber?: string;
    emailAddress?: string;
    gender?: string;
  };
  seat?: {
    id?: string | number;
    seatNumber?: string;
  };
}

interface KimsengBookingDetailResponse {
  bookingNo?: string;
  phoneNumber?: string;
  creator?: {
    firstName?: string;
    lastName?: string;
    phoneNumber?: string;
  } | null;
  customer?: {
    phoneNumber?: string;
  } | null;
  passenger?: {
    name?: string;
    phoneNumber?: string;
  } | null;
}

interface KimsengSeatLayout {
  scheduleVehicleSeats?: KimsengScheduleSeat[];
}

interface KimsengPreviewLayoutResponse {
  seatLayouts?: KimsengSeatLayout[];
}

const SESSION_CACHE_TTL_MS = 60_000;

const globalForBot = globalThis as typeof globalThis & {
  __ksWarmBrowser?: WarmBrowserState;
  __ksAutomationLockMap?: Map<string, Promise<unknown>>;
  __ksApiSessionCacheMap?: Map<string, { session: ApiSessionData; fetchedAt: number }>;
};

function runExclusive<T>(scopeKey: string, task: () => Promise<T>): Promise<T> {
  if (!globalForBot.__ksAutomationLockMap) {
    globalForBot.__ksAutomationLockMap = new Map();
  }
  const lockMap = globalForBot.__ksAutomationLockMap;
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

function getCachedApiSession(scopeKey: string): ApiSessionData | null {
  const cacheMap = globalForBot.__ksApiSessionCacheMap;
  if (!cacheMap) return null;
  const cached = cacheMap.get(scopeKey);
  if (!cached) return null;
  if (Date.now() - cached.fetchedAt >= SESSION_CACHE_TTL_MS) {
    cacheMap.delete(scopeKey);
    return null;
  }
  return cached.session;
}

function setCachedApiSession(scopeKey: string, session: ApiSessionData): void {
  if (!globalForBot.__ksApiSessionCacheMap) {
    globalForBot.__ksApiSessionCacheMap = new Map();
  }
  const cacheMap = globalForBot.__ksApiSessionCacheMap;
  if (!cacheMap.has(scopeKey) && cacheMap.size >= MAX_SESSION_CACHE_ENTRIES) {
    const oldestKey = cacheMap.keys().next().value;
    if (oldestKey !== undefined) {
      cacheMap.delete(oldestKey);
    }
  }
  cacheMap.set(scopeKey, { session, fetchedAt: Date.now() });
}

function clearCachedApiSession(scopeKey: string): void {
  globalForBot.__ksApiSessionCacheMap?.delete(scopeKey);
}

function escapeCssAttr(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

async function saveSessionMeta(emailHint?: string, deviceId?: string | null): Promise<void> {
  const validDeviceId = resolveDeviceScope(deviceId);
  if (!validDeviceId) return;

  if (isDatabaseConfigured()) {
    let resolvedHint = emailHint;
    if (!resolvedHint) {
      const existing = await getAppState<{ emailHint?: string | null }>(
        dbSessionMetaKey(validDeviceId)
      ).catch(() => null);
      resolvedHint = existing?.emailHint ?? undefined;
    }
    await setAppState(dbSessionMetaKey(validDeviceId), {
      lastAuthenticatedAt: new Date().toISOString(),
      emailHint: resolvedHint ?? null,
    });
    return;
  }

  await fs.mkdir(deviceAuthDir(validDeviceId), { recursive: true });
  let resolvedHint = emailHint;
  if (!resolvedHint) {
    try {
      const existing = JSON.parse(
        await fs.readFile(deviceSessionMetaPath(validDeviceId), "utf8")
      ) as {
        emailHint?: string;
      };
      resolvedHint = existing.emailHint;
    } catch {
      resolvedHint = undefined;
    }
  }
  await fs.writeFile(
    deviceSessionMetaPath(validDeviceId),
    JSON.stringify(
      {
        lastAuthenticatedAt: new Date().toISOString(),
        emailHint: resolvedHint ?? null,
      },
      null,
      2
    ),
    "utf8"
  );
}

async function saveApiSession(
  session: ApiSessionData,
  deviceId?: string | null
): Promise<void> {
  const validDeviceId = resolveDeviceScope(deviceId);
  const scopeKey = validDeviceId ?? ENV_SCOPE_KEY;
  setCachedApiSession(scopeKey, session);
  if (!validDeviceId) return;

  if (isDatabaseConfigured()) {
    await setAppState(dbApiSessionKey(validDeviceId), session);
    return;
  }
  await fs.mkdir(deviceAuthDir(validDeviceId), { recursive: true });
  await fs.writeFile(
    deviceApiSessionPath(validDeviceId),
    JSON.stringify(session, null, 2),
    "utf8"
  );
}

function sanitizeApiSession(parsed: Partial<ApiSessionData> | null): ApiSessionData | null {
  if (parsed?.accessToken && typeof parsed.userId === "number") {
    return {
      accessToken: parsed.accessToken,
      userId: parsed.userId,
      defaultPhone: parsed.defaultPhone || "+85512786000",
      email: parsed.email || "",
      savedAt: parsed.savedAt || "",
    };
  }
  return null;
}

async function readApiSession(deviceId?: string | null): Promise<ApiSessionData | null> {
  const validDeviceId = resolveDeviceScope(deviceId);
  const scopeKey = validDeviceId ?? ENV_SCOPE_KEY;
  const cached = getCachedApiSession(scopeKey);
  if (cached) {
    return cached;
  }

  if (!validDeviceId) {
    return null;
  }

  let session: ApiSessionData | null = null;
  if (isDatabaseConfigured()) {
    try {
      const parsed = await getAppState<Partial<ApiSessionData>>(
        dbApiSessionKey(validDeviceId)
      );
      session = sanitizeApiSession(parsed);
    } catch {
      return null;
    }
  } else {
    try {
      const raw = await fs.readFile(deviceApiSessionPath(validDeviceId), "utf8");
      session = sanitizeApiSession(JSON.parse(raw) as Partial<ApiSessionData>);
    } catch {
      return null;
    }
  }

  if (session) {
    setCachedApiSession(scopeKey, session);
  }
  return session;
}

async function readSavedCredentialsOnly(deviceId?: string | null): Promise<{
  email: string;
  password: string;
} | null> {
  const validDeviceId = resolveDeviceScope(deviceId);
  if (!validDeviceId) return null;

  if (isDatabaseConfigured()) {
    try {
      const parsed = await getAppState<{ email?: string; password?: string }>(
        dbCredentialsKey(validDeviceId)
      );
      if (parsed?.email?.trim() && parsed.password) {
        return { email: parsed.email.trim(), password: parsed.password };
      }
    } catch {
      return null;
    }
    return null;
  }

  try {
    const raw = await fs.readFile(deviceCredentialsPath(validDeviceId), "utf8");
    const parsed = JSON.parse(raw) as { email?: string; password?: string };
    if (parsed.email?.trim() && parsed.password) {
      return { email: parsed.email.trim(), password: parsed.password };
    }
  } catch {
    return null;
  }
  return null;
}

export async function readStoredCredentials(deviceId?: string | null): Promise<{
  email: string;
  password: string;
} | null> {
  const saved = await readSavedCredentialsOnly(deviceId);
  if (saved) return saved;

  const envEmail = process.env.KIMSENG_EMAIL?.trim();
  const envPassword = process.env.KIMSENG_PASSWORD?.trim();
  if (envEmail && envPassword) {
    return { email: envEmail, password: envPassword };
  }
  return null;
}

function getPhnomPenhNow(): { dateKey: string; secondsSinceMidnight: number } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const dateKey = `${get("year")}-${get("month")}-${get("day")}`;
  const h = Number.parseInt(get("hour"), 10) % 24;
  const m = Number.parseInt(get("minute"), 10);
  const s = Number.parseInt(get("second"), 10);
  return { dateKey, secondsSinceMidnight: h * 3600 + m * 60 + s };
}

function isScheduleDeparted(kimsengDate: string, fromSeconds?: number): boolean {
  const m = kimsengDate.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!m) return false;
  const scheduleDateKey = `${m[3]}-${m[2]}-${m[1]}`;
  const now = getPhnomPenhNow();
  if (scheduleDateKey < now.dateKey) return true;
  if (scheduleDateKey > now.dateKey) return false;
  if (typeof fromSeconds === "number") {
    return now.secondsSinceMidnight > fromSeconds;
  }
  return false;
}

async function authenticateViaApi(
  email: string,
  password: string,
  deviceId?: string | null
): Promise<{ ok: true; session: ApiSessionData } | { ok: false; message: string }> {
  try {
    const loginRes = await fetch(`${KIMSENG_BASE_URL}/api/auth/v1/login`, {
      method: "POST",
      headers: {
        ...KIMSENG_COMMON_HEADERS,
        "x-sub-domain": "kimseng",
      },
      body: JSON.stringify({
        username: email.trim(),
        password,
        subDomain: "kimseng",
      }),
      signal: AbortSignal.timeout(10000),
    });

    const loginJson = (await loginRes.json().catch(() => ({}))) as {
      userId?: number;
      accessToken?: { token?: string } | string;
      message?: string;
      errorMessages?: string;
    };

    const token =
      typeof loginJson.accessToken === "string"
        ? loginJson.accessToken
        : loginJson.accessToken?.token;

    if (!loginRes.ok || !token) {
      return {
        ok: false,
        message:
          loginJson.message ||
          loginJson.errorMessages ||
          "Invalid email or password on admin.kimsengexpress.com.",
      };
    }

    let userId = typeof loginJson.userId === "number" ? loginJson.userId : 0;
    let defaultPhone = "+85512786000";

    const meRes = await fetch(`${KIMSENG_BASE_URL}/api/user/v1/me`, {
      headers: {
        ...KIMSENG_COMMON_HEADERS,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(8000),
    }).catch(() => null);

    if (meRes?.ok) {
      const meJson = (await meRes.json().catch(() => ({}))) as {
        user?: { id?: number; phoneNumber?: string; phone?: string };
      };
      if (typeof meJson.user?.id === "number") {
        userId = meJson.user.id;
      }
      const phone = meJson.user?.phoneNumber || meJson.user?.phone;
      if (phone) {
        defaultPhone = phone.startsWith("+") ? phone : `+${phone}`;
      }
    }

    const session: ApiSessionData = {
      accessToken: token,
      userId,
      defaultPhone,
      email: email.trim(),
      savedAt: new Date().toISOString(),
    };

    await saveApiSession(session, deviceId);
    await saveSessionMeta(email.trim(), deviceId);
    return { ok: true, session };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? `Kimseng API login failed: ${error.message}`
          : "Kimseng API login failed.",
    };
  }
}

async function ensureApiSession(deviceId?: string | null): Promise<
  { ok: true; session: ApiSessionData } | { ok: false; message: string }
> {
  const existing = await readApiSession(deviceId);
  if (existing) {
    return { ok: true, session: existing };
  }
  const creds = await readStoredCredentials(deviceId);
  if (!creds) {
    return {
      ok: false,
      message: "Not logged into Kimseng Express. Click 'Login / Connect Kimseng' in the header first.",
    };
  }
  return authenticateViaApi(creds.email, creds.password, deviceId);
}

async function fetchKimsengJson<T>(
  urlPath: string,
  session: ApiSessionData,
  deviceId?: string | null,
  init: RequestInit = {}
): Promise<{ status: number; data: T; session: ApiSessionData }> {
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;
  const makeRequest = async (tok: string) => {
    const res = await fetch(`${KIMSENG_BASE_URL}${urlPath}`, {
      ...init,
      headers: {
        ...KIMSENG_COMMON_HEADERS,
        Authorization: `Bearer ${tok}`,
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(10000),
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { status: res.status, data };
  };

  let activeSession = session;
  let result = await makeRequest(activeSession.accessToken);

  if (result.status === 401) {
    clearCachedApiSession(scopeKey);
    const creds = await readStoredCredentials(deviceId);
    if (creds) {
      const reLogin = await authenticateViaApi(creds.email, creds.password, deviceId);
      if (reLogin.ok) {
        activeSession = reLogin.session;
        result = await makeRequest(activeSession.accessToken);
      }
    }
  }

  return { status: result.status, data: result.data, session: activeSession };
}

function pickDefaultPriceItem(prices: KimsengPriceGroup[] | undefined): {
  priceId: number;
  nationalityId: number;
  amount: number;
} {
  if (Array.isArray(prices) && prices.length > 0) {
    const preferred =
      prices.find((p) => p.nationalId === 2 || p.nationality?.id === 2) ?? prices[0];
    const child = preferred.children?.[0];
    const nationalityId = preferred.nationalId ?? preferred.nationality?.id ?? 2;
    const priceId = child?.priceId ?? 1;
    const amount = typeof child?.amount === "number" ? child.amount : 8;
    return { priceId, nationalityId, amount };
  }
  return { priceId: 1, nationalityId: 2, amount: 8 };
}

export function formatConflictBookerFeedback(
  createdByRaw: string,
  phoneNumber: string
): { label: string; phoneNumber?: string; displayText: string } {
  const trimmedCreator = createdByRaw.trim();
  const phone = phoneNumber.trim();

  if (/12\s*go/i.test(trimmedCreator)) {
    return {
      label: "SUNWAY",
      phoneNumber: phone || undefined,
      displayText: phone ? `SUNWAY — ${phone}` : "SUNWAY",
    };
  }

  if (/sima/i.test(trimmedCreator)) {
    return {
      label: "Sima",
      phoneNumber: phone || undefined,
      displayText: phone ? `Sima — ${phone}` : "Sima",
    };
  }

  if (/memotechs?|wow\s*now/i.test(trimmedCreator)) {
    return {
      label: "WOW NOW",
      phoneNumber: phone || undefined,
      displayText: phone ? `WOW NOW — ${phone}` : "WOW NOW",
    };
  }

  if (/kimseng|kimsen/i.test(trimmedCreator)) {
    return {
      label: "Kimseng",
      phoneNumber: undefined,
      displayText: "Kimseng",
    };
  }

  const label = trimmedCreator || "Unknown";
  return {
    label,
    phoneNumber: phone || undefined,
    displayText: phone ? `${label} — ${phone}` : label,
  };
}

export function formatConflictMessage(details: SeatConflictInfo[], prefix?: string): string {
  const summary = details.map((d) => `Seat ${d.seat}: ${d.displayText}`).join("; ");
  if (prefix) {
    return `${prefix} (${summary})`;
  }
  if (details.length === 1) {
    return `Seat ${details[0].seat} already booked: ${details[0].displayText}`;
  }
  return `Seats already booked — ${summary}`;
}

async function inspectOccupiedSeats(
  occupiedSeats: Array<{ seatNum: string; svs: KimsengScheduleSeat }>,
  initialSession: ApiSessionData,
  deviceId?: string | null
): Promise<{ details: SeatConflictInfo[]; session: ApiSessionData }> {
  let session = initialSession;
  const bookingIds = Array.from(
    new Set(
      occupiedSeats
        .map((item) =>
          item.svs.bookingId !== undefined && item.svs.bookingId !== null
            ? String(item.svs.bookingId).trim()
            : ""
        )
        .filter(Boolean)
    )
  );

  const detailMap = new Map<string, KimsengBookingDetailResponse>();
  if (bookingIds.length > 0) {
    const lookups = await Promise.all(
      bookingIds.map(async (id) => {
        try {
          const res = await fetchKimsengJson<KimsengBookingDetailResponse>(
            `/api/booking/v1/${encodeURIComponent(id)}`,
            session,
            deviceId
          );
          return { id, res };
        } catch {
          return null;
        }
      })
    );

    for (const entry of lookups) {
      if (!entry) continue;
      session = entry.res.session;
      if (entry.res.status >= 200 && entry.res.status < 300 && entry.res.data) {
        detailMap.set(entry.id, entry.res.data);
      }
    }
  }

  const details: SeatConflictInfo[] = occupiedSeats.map(({ seatNum, svs }) => {
    const bookingId =
      svs.bookingId !== undefined && svs.bookingId !== null
        ? String(svs.bookingId).trim()
        : "";
    const detail = bookingId ? detailMap.get(bookingId) : undefined;
    const createdByRaw = [detail?.creator?.firstName, detail?.creator?.lastName]
      .filter(Boolean)
      .join(" ")
      .trim();
    const rawPhone =
      detail?.passenger?.phoneNumber?.trim() ||
      svs.passenger?.phoneNumber?.trim() ||
      detail?.phoneNumber?.trim() ||
      detail?.customer?.phoneNumber?.trim() ||
      "";
    const ticketId = detail?.bookingNo?.trim() || undefined;
    const formatted = formatConflictBookerFeedback(createdByRaw, rawPhone);

    return {
      seat: seatNum,
      label: formatted.label,
      phoneNumber: formatted.phoneNumber,
      displayText: formatted.displayText,
      createdByRaw: createdByRaw || undefined,
      ticketId,
    };
  });

  return { details, session };
}

function buildSeatLookupMap(
  layoutData: KimsengPreviewLayoutResponse | undefined
): Map<string, KimsengScheduleSeat> {
  const seatByNum = new Map<string, KimsengScheduleSeat>();
  for (const layout of layoutData?.seatLayouts ?? []) {
    for (const svs of layout.scheduleVehicleSeats ?? []) {
      const seatNum = svs.seat?.seatNumber?.trim();
      if (svs.seatType === 1 && seatNum) {
        seatByNum.set(seatNum, svs);
      }
    }
  }
  return seatByNum;
}

function pickScheduleCandidates(
  schedules: KimsengScheduleListItem[],
  booking: BookingQueueItem
): {
  openCandidates: Array<{ item: KimsengScheduleListItem; score: number; summaryText: string }>;
  soldOutCandidates: Array<{ item: KimsengScheduleListItem; score: number; summaryText: string }>;
  sawDeparted: boolean;
} {
  const targetTime = normalizeDepartureTime(booking.departureTime);
  const fromName = getLocationName(booking.fromId).toLowerCase();
  const toName = getLocationName(booking.toId).toLowerCase();
  const maxSeatNum = booking.seats
    .map((s) => Number.parseInt(s, 10))
    .filter((n) => Number.isFinite(n))
    .reduce((max, n) => Math.max(max, n), 0);

  let sawDeparted = false;
  const openCandidates: Array<{ item: KimsengScheduleListItem; score: number; summaryText: string }> =
    [];
  const soldOutCandidates: Array<{
    item: KimsengScheduleListItem;
    score: number;
    summaryText: string;
  }> = [];

  for (const item of schedules) {
    const itemTime = normalizeDepartureTime(item.departureAt ?? "");
    if (itemTime !== targetTime) continue;

    if (isScheduleDeparted(booking.kimsengDate, item.from)) {
      sawDeparted = true;
      continue;
    }

    let score = 0;
    const totalSeats = item.totalSeats ?? 0;
    if (totalSeats > 0 && maxSeatNum > totalSeats) {
      score -= 1000;
    }

    const routeLower = (item.name ?? "").toLowerCase();
    const exactRoute = `${fromName} - ${toName}`;
    if (routeLower.includes(exactRoute)) {
      score += 10;
      if (routeLower === exactRoute) {
        score += 5;
      }
    }

    const vehicleLabel = item.vehicleType?.name
      ? `${item.vehicleType.name}${totalSeats ? ` - ${totalSeats} Seats` : ""}`
      : "Schedule";

    const candidate = {
      item,
      score,
      summaryText: `${itemTime} | ${vehicleLabel}`,
    };

    if ((item.availableSeats ?? 0) <= 0) {
      soldOutCandidates.push(candidate);
    } else {
      openCandidates.push(candidate);
    }
  }

  openCandidates.sort((a, b) => b.score - a.score);
  soldOutCandidates.sort((a, b) => b.score - a.score);
  return { openCandidates, soldOutCandidates, sawDeparted };
}

async function inspectOccupiedSeatsForSchedule(
  scheduleId: number,
  kimsengDate: string,
  targetSeats: string[],
  initialSession: ApiSessionData,
  deviceId?: string | null
): Promise<{
  session: ApiSessionData;
  layoutOk: boolean;
  layoutStatus: number;
  seatByNum: Map<string, KimsengScheduleSeat>;
  missingSeats: string[];
  occupiedSeats: Array<{ seatNum: string; svs: KimsengScheduleSeat }>;
  selectedSeats: Array<{ seatNum: string; seatId: number }>;
  conflictDetails: SeatConflictInfo[];
}> {
  let session = initialSession;
  const layoutPath = `/api/schedule-line/v1/${scheduleId}/preview-seat-layout?date=${encodeURIComponent(
    kimsengDate
  )}`;
  const layoutRes = await fetchKimsengJson<KimsengPreviewLayoutResponse>(
    layoutPath,
    session,
    deviceId
  );
  session = layoutRes.session;

  if (layoutRes.status < 200 || layoutRes.status >= 300) {
    return {
      session,
      layoutOk: false,
      layoutStatus: layoutRes.status,
      seatByNum: new Map(),
      missingSeats: [],
      occupiedSeats: [],
      selectedSeats: [],
      conflictDetails: [],
    };
  }

  const seatByNum = buildSeatLookupMap(layoutRes.data);
  const missingSeats: string[] = [];
  const occupiedSeats: Array<{ seatNum: string; svs: KimsengScheduleSeat }> = [];
  const selectedSeats: Array<{ seatNum: string; seatId: number }> = [];

  for (const rawSeat of targetSeats) {
    const seatNum = rawSeat.trim();
    const svs = seatByNum.get(seatNum);
    const seatId = Number(svs?.seat?.id);
    if (!svs || !Number.isFinite(seatId)) {
      missingSeats.push(seatNum);
      continue;
    }
    if ((typeof svs.status === "number" ? svs.status : 0) !== 1) {
      occupiedSeats.push({ seatNum, svs });
      continue;
    }
    selectedSeats.push({ seatNum, seatId });
  }

  let conflictDetails: SeatConflictInfo[] = [];
  if (occupiedSeats.length > 0) {
    const inspected = await inspectOccupiedSeats(occupiedSeats, session, deviceId);
    conflictDetails = inspected.details;
    session = inspected.session;
  }

  return {
    session,
    layoutOk: true,
    layoutStatus: layoutRes.status,
    seatByNum,
    missingSeats,
    occupiedSeats,
    selectedSeats,
    conflictDetails,
  };
}

async function lookupBookingConflictsViaApi(
  booking: BookingQueueItem,
  deviceId?: string | null
): Promise<{ matchedScheduleText?: string; details: SeatConflictInfo[] }> {
  try {
    const auth = await ensureApiSession(deviceId);
    if (!auth.ok || booking.fromId === null || booking.toId === null) {
      return { details: [] };
    }

    let session = auth.session;
    const listPath = `/api/schedule-line/v1/list?date=${encodeURIComponent(
      booking.kimsengDate
    )}&from=${booking.fromId}&limit=100&offset=0&to=${booking.toId}`;
    const listRes = await fetchKimsengJson<{ data?: KimsengScheduleListItem[] }>(
      listPath,
      session,
      deviceId
    );
    session = listRes.session;

    const schedules = Array.isArray(listRes.data?.data) ? listRes.data.data : [];
    const { openCandidates, soldOutCandidates } = pickScheduleCandidates(schedules, booking);
    const candidate = openCandidates[0] ?? soldOutCandidates[0];
    if (!candidate) {
      return { details: [] };
    }

    const inspection = await inspectOccupiedSeatsForSchedule(
      candidate.item.id,
      booking.kimsengDate,
      booking.seats,
      session,
      deviceId
    );
    return {
      matchedScheduleText: candidate.summaryText,
      details: inspection.conflictDetails,
    };
  } catch {
    return { details: [] };
  }
}

async function executeViaDirectApi(
  booking: BookingQueueItem,
  dryRun: boolean,
  startedAt: number,
  deviceId?: string | null
): Promise<ExecutionResult> {
  const auth = await ensureApiSession(deviceId);
  if (!auth.ok) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: auth.message,
    };
  }

  let session = auth.session;

  const listPath = `/api/schedule-line/v1/list?date=${encodeURIComponent(
    booking.kimsengDate
  )}&from=${booking.fromId}&limit=100&offset=0&to=${booking.toId}`;

  const listRes = await fetchKimsengJson<{
    data?: KimsengScheduleListItem[];
    message?: string;
  }>(listPath, session, deviceId);
  session = listRes.session;

  if (listRes.status === 401) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: "Session expired. Click 'Login / Connect Kimseng' in the header first.",
    };
  }

  if (listRes.status < 200 || listRes.status >= 300) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: `Failed to load schedules (HTTP ${listRes.status}${
        listRes.data?.message ? `: ${listRes.data.message}` : ""
      }).`,
    };
  }

  const schedules = Array.isArray(listRes.data?.data) ? listRes.data.data : [];
  if (schedules.length === 0) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: `No schedules returned on ${booking.kimsengDate} for ${getLocationName(
        booking.fromId
      )} -> ${getLocationName(booking.toId)}.`,
    };
  }

  const targetTime = normalizeDepartureTime(booking.departureTime);
  const { openCandidates, soldOutCandidates, sawDeparted } = pickScheduleCandidates(
    schedules,
    booking
  );

  if (openCandidates.length === 0) {
    if (soldOutCandidates.length > 0) {
      const soldOutWinner = soldOutCandidates[0];
      const soldOutInspect = await inspectOccupiedSeatsForSchedule(
        soldOutWinner.item.id,
        booking.kimsengDate,
        booking.seats,
        session,
        deviceId
      );
      if (soldOutInspect.conflictDetails.length > 0) {
        return {
          status: "conflict",
          durationMs: Date.now() - startedAt,
          matchedScheduleText: soldOutWinner.summaryText,
          conflictDetails: soldOutInspect.conflictDetails,
          message: formatConflictMessage(soldOutInspect.conflictDetails),
        };
      }
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        matchedScheduleText: soldOutWinner.summaryText,
        message: `Trip at ${targetTime} on ${booking.kimsengDate} is sold out.`,
      };
    }

    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: sawDeparted
        ? `Trip at ${targetTime} on ${booking.kimsengDate} has already departed.`
        : `No active schedule found at ${targetTime} on ${booking.kimsengDate}.`,
    };
  }

  const winner = openCandidates[0];
  const matchedScheduleText = winner.summaryText;

  const inspection = await inspectOccupiedSeatsForSchedule(
    winner.item.id,
    booking.kimsengDate,
    booking.seats,
    session,
    deviceId
  );
  session = inspection.session;

  if (!inspection.layoutOk) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      message: `Failed to fetch seat layout (HTTP ${inspection.layoutStatus}).`,
    };
  }

  if (inspection.conflictDetails.length > 0) {
    const missingSuffix =
      inspection.missingSeats.length > 0
        ? ` (Seat ${inspection.missingSeats.join(", ")} not found)`
        : "";
    return {
      status: "conflict",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      conflictDetails: inspection.conflictDetails,
      message: `${formatConflictMessage(inspection.conflictDetails)}${missingSuffix}`,
    };
  }

  if (inspection.missingSeats.length > 0) {
    return {
      status: "conflict",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      message: `Seat(s) ${inspection.missingSeats.join(", ")} do not exist on ${matchedScheduleText}.`,
    };
  }

  const { selectedSeats } = inspection;

  if (dryRun) {
    const durationMs = Date.now() - startedAt;
    return {
      status: "dry_run_ok",
      durationMs,
      matchedScheduleText,
      message: `Dry run OK in ${(durationMs / 1000).toFixed(2)}s: seat(s) [${booking.seats.join(
        ", "
      )}] available on ${matchedScheduleText}.`,
    };
  }

  const price = pickDefaultPriceItem(winner.item.prices);
  const slashDate = booking.kimsengDate.replace(/-/g, "/");
  const createPayload = {
    discount: 0,
    notation: "",
    date: slashDate,
    bookingItems: selectedSeats.map((s) => ({
      seatId: s.seatId,
      priceId: price.priceId,
      nationalityId: price.nationalityId,
      amount: price.amount,
      gender: "Male",
    })),
    saleId: session.userId,
    type: 1,
    paymentMethodId: 1,
    scheduleLineId: winner.item.id,
    phoneNumber: session.defaultPhone,
    customer: {
      phoneNumber: session.defaultPhone,
    },
  };

  const createRes = await fetchKimsengJson<{ message?: string; errorMessages?: string }>(
    "/api/booking/v1/create",
    session,
    deviceId,
    {
      method: "POST",
      body: JSON.stringify(createPayload),
    }
  );
  session = createRes.session;

  if (createRes.status < 200 || createRes.status >= 300) {
    const rejectionPrefix = `Kimseng portal rejected booking (HTTP ${createRes.status}${
      createRes.data?.message || createRes.data?.errorMessages
        ? `: ${createRes.data.message || createRes.data.errorMessages}`
        : ""
    })`;
    const postRejectCheck = await inspectOccupiedSeatsForSchedule(
      winner.item.id,
      booking.kimsengDate,
      booking.seats,
      session,
      deviceId
    ).catch(() => null);

    if (postRejectCheck && postRejectCheck.conflictDetails.length > 0) {
      return {
        status: "conflict",
        durationMs: Date.now() - startedAt,
        matchedScheduleText,
        conflictDetails: postRejectCheck.conflictDetails,
        message: formatConflictMessage(postRejectCheck.conflictDetails, rejectionPrefix),
      };
    }

    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      matchedScheduleText,
      message: `${rejectionPrefix}.`,
    };
  }

  const durationMs = Date.now() - startedAt;
  return {
    status: "booked",
    durationMs,
    matchedScheduleText,
    message: `Booked seat(s) [${booking.seats.join(", ")}] in ${(durationMs / 1000).toFixed(
      2
    )}s on ${matchedScheduleText}.`,
  };
}

async function launchPersistentBrowser(
  headless: boolean,
  scopeKey: string
): Promise<BrowserContext> {
  if (process.env.VERCEL === "1") {
    throw new Error(
      "Show Browser Window mode is not available on Vercel Serverless. Uncheck 'Show Browser Window' to use fast REST API mode."
    );
  }
  const userDataDir = deviceUserDataDir(scopeKey);
  await fs.mkdir(userDataDir, { recursive: true });
  const playwrightModule = "playwright";
  const { chromium } = (await import(playwrightModule)) as typeof import("playwright");
  return chromium.launchPersistentContext(userDataDir, {
    headless,
    viewport: { width: 1360, height: 900 },
  });
}

async function getWarmPage(
  headless: boolean,
  scopeKey: string
): Promise<{ context: BrowserContext; page: Page }> {
  const existing = globalForBot.__ksWarmBrowser;
  if (
    existing &&
    existing.scopeKey === scopeKey &&
    existing.headless === headless &&
    !existing.page.isClosed()
  ) {
    return { context: existing.context, page: existing.page };
  }

  if (existing) {
    globalForBot.__ksWarmBrowser = undefined;
    await existing.context.close().catch(() => undefined);
  }

  const context = await launchPersistentBrowser(headless, scopeKey);
  const page = context.pages()[0] ?? (await context.newPage());
  const state: WarmBrowserState = { context, page, headless, scopeKey };
  globalForBot.__ksWarmBrowser = state;

  context.on("close", () => {
    if (globalForBot.__ksWarmBrowser === state) {
      globalForBot.__ksWarmBrowser = undefined;
    }
  });

  return { context, page };
}

async function attemptStoredOrEnvLogin(
  page: Page,
  deviceId?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const creds = await readStoredCredentials(deviceId);
  if (!creds) {
    return {
      ok: false,
      error: "Not logged into Kimseng Express. Click 'Login / Connect Kimseng' in the header first.",
    };
  }

  try {
    await page.locator("input#username").waitFor({ state: "visible", timeout: 8000 });
    await page.locator("input#username").fill(creds.email);
    await page.locator("input#password").fill(creds.password);

    const rememberCheckbox = page.locator('input[type="checkbox"].ant-checkbox-input').first();
    if ((await rememberCheckbox.count()) > 0 && !(await rememberCheckbox.isChecked())) {
      await rememberCheckbox.check().catch(() => undefined);
    }

    await page.locator('button[type="submit"]').first().click();
    await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 15000 });
    await saveSessionMeta(creds.email, deviceId);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        "Auto-login failed on admin.kimsengexpress.com. Click 'Login / Connect Kimseng' to sign in again.",
    };
  }
}

export interface KimsengAuthStatus {
  hasSavedSession: boolean;
  lastAuthenticatedAt: string | null;
  emailHint: string | null;
  hasSavedCredentials: boolean;
  hasEnvCredentials: boolean;
}

/**
 * Checks whether a persisted Kimseng API/browser session or saved/.env credentials exist for this device.
 */
export async function getAuthStatus(deviceId?: string | null): Promise<KimsengAuthStatus> {
  const hasEnvCredentials = Boolean(
    process.env.KIMSENG_EMAIL?.trim() && process.env.KIMSENG_PASSWORD?.trim()
  );

  const validDeviceId = resolveDeviceScope(deviceId);
  if (!validDeviceId) {
    return {
      hasSavedSession: false,
      lastAuthenticatedAt: null,
      emailHint: null,
      hasSavedCredentials: false,
      hasEnvCredentials,
    };
  }

  const readMeta = async (): Promise<{
    lastAuthenticatedAt?: string;
    emailHint?: string | null;
  } | null> => {
    if (isDatabaseConfigured()) {
      return getAppState<{ lastAuthenticatedAt?: string; emailHint?: string | null }>(
        dbSessionMetaKey(validDeviceId)
      ).catch(() => null);
    }
    try {
      const raw = await fs.readFile(deviceSessionMetaPath(validDeviceId), "utf8");
      return JSON.parse(raw) as {
        lastAuthenticatedAt?: string;
        emailHint?: string | null;
      };
    } catch {
      return null;
    }
  };

  const [savedCreds, apiSession, meta] = await Promise.all([
    readSavedCredentialsOnly(validDeviceId),
    readApiSession(validDeviceId),
    readMeta(),
  ]);

  const hasSavedCredentials = Boolean(savedCreds);
  const credentialEmailHint = savedCreds?.email ?? null;

  if (meta) {
    return {
      hasSavedSession: true,
      lastAuthenticatedAt: meta.lastAuthenticatedAt ?? apiSession?.savedAt ?? null,
      emailHint: meta.emailHint ?? apiSession?.email ?? credentialEmailHint,
      hasSavedCredentials,
      hasEnvCredentials,
    };
  }

  return {
    hasSavedSession: Boolean(apiSession),
    lastAuthenticatedAt: apiSession?.savedAt ?? null,
    emailHint: apiSession?.email || credentialEmailHint,
    hasSavedCredentials,
    hasEnvCredentials,
  };
}

/**
 * Signs into admin.kimsengexpress.com directly via REST API (~300ms) and persists the session per device.
 */
export async function loginWithKimsengCredentials(
  email: string,
  password: string,
  rememberCredentials = true,
  deviceId?: string | null
): Promise<{ authenticated: boolean; message: string }> {
  const trimmedEmail = email.trim();
  if (!trimmedEmail || !password) {
    return {
      authenticated: false,
      message: "Please enter both email and password.",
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
    if (globalForBot.__ksWarmBrowser?.scopeKey === validDeviceId) {
      const warm = globalForBot.__ksWarmBrowser;
      globalForBot.__ksWarmBrowser = undefined;
      await warm.context.close().catch(() => undefined);
    }

    const authRes = await authenticateViaApi(trimmedEmail, password, validDeviceId);
    if (!authRes.ok) {
      return {
        authenticated: false,
        message: authRes.message,
      };
    }

    if (isDatabaseConfigured()) {
      if (rememberCredentials) {
        await setAppState(dbCredentialsKey(validDeviceId), { email: trimmedEmail, password });
      } else {
        await deleteAppState(dbCredentialsKey(validDeviceId)).catch(() => undefined);
      }
    } else if (rememberCredentials) {
      await fs.mkdir(deviceAuthDir(validDeviceId), { recursive: true });
      await fs.writeFile(
        deviceCredentialsPath(validDeviceId),
        JSON.stringify({ email: trimmedEmail, password }, null, 2),
        "utf8"
      );
    } else {
      await fs.rm(deviceCredentialsPath(validDeviceId), { force: true }).catch(() => undefined);
    }

    return {
      authenticated: true,
      message: `Connected to Kimseng Express as ${trimmedEmail}.`,
    };
  });
}

/**
 * Closes any warm Chromium instance for this device and clears persisted Kimseng session/credentials.
 */
export async function disconnectKimsengSession(deviceId?: string | null): Promise<void> {
  const validDeviceId = resolveDeviceScope(deviceId);
  if (!validDeviceId) return;

  clearCachedApiSession(validDeviceId);
  return runExclusive(validDeviceId, async () => {
    const warm = globalForBot.__ksWarmBrowser;
    if (warm && warm.scopeKey === validDeviceId) {
      globalForBot.__ksWarmBrowser = undefined;
      await warm.context.close().catch(() => undefined);
    }
    if (isDatabaseConfigured()) {
      await Promise.all([
        deleteAppState(dbApiSessionKey(validDeviceId)).catch(() => undefined),
        deleteAppState(dbSessionMetaKey(validDeviceId)).catch(() => undefined),
        deleteAppState(dbCredentialsKey(validDeviceId)).catch(() => undefined),
      ]);
    }
    await fs.rm(deviceApiSessionPath(validDeviceId), { force: true }).catch(() => undefined);
    await fs.rm(deviceSessionMetaPath(validDeviceId), { force: true }).catch(() => undefined);
    await fs.rm(deviceCredentialsPath(validDeviceId), { force: true }).catch(() => undefined);
    await fs
      .rm(deviceUserDataDir(validDeviceId), { recursive: true, force: true })
      .catch(() => undefined);
  });
}

async function selectBestScheduleCardFast(
  page: Page,
  booking: BookingQueueItem
): Promise<{ found: boolean; soldOut?: boolean; summaryText?: string; errorMessage?: string }> {
  const fromName = getLocationName(booking.fromId).toLowerCase();
  const toName = getLocationName(booking.toId).toLowerCase();
  const maxSeatNum = booking.seats
    .map((s) => Number.parseInt(s, 10))
    .filter((n) => Number.isFinite(n))
    .reduce((max, n) => Math.max(max, n), 0);

  return page.evaluate(
    ({ targetTime, fromNameArg, toNameArg, maxSeatArg, kimsengDate }) => {
      const normalizeTime = (raw: string): string => {
        const cleaned = raw.trim().replace(/\s+/g, " ").toUpperCase();
        const amPm = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
        if (amPm) {
          return `${amPm[1].padStart(2, "0")}:${amPm[2]} ${amPm[3].toUpperCase()}`;
        }
        return cleaned;
      };

      const cards = Array.from(document.querySelectorAll<HTMLElement>(".ant-card"));
      for (const c of cards) {
        c.removeAttribute("data-ks-match");
      }

      if (cards.length === 0) {
        return {
          found: false,
          errorMessage: `No schedules returned on ${kimsengDate}.`,
        };
      }

      const normalizedTarget = normalizeTime(targetTime);
      let sawDeparted = false;
      let sawSoldOut = false;

      const candidates: Array<{ card: HTMLElement; score: number; summaryText: string }> = [];

      for (const card of cards) {
        const h1 = card.querySelector("h1");
        if (!h1) continue;
        const cardTime = normalizeTime(h1.textContent ?? "");
        if (cardTime !== normalizedTarget) continue;

        const fullText = (card.innerText || "").replace(/\s+/g, " ").trim();
        const tags = Array.from(card.querySelectorAll(".ant-tag")).map((t) =>
          (t.textContent || "").toLowerCase()
        );
        const departed =
          tags.some((t) => t.includes("departed")) || /\bdeparted\b/i.test(fullText);

        const buttons = Array.from(card.querySelectorAll<HTMLButtonElement>("button"));
        const selectBtn = buttons.find((b) => /select seat/i.test(b.textContent || ""));
        const soldOut =
          !selectBtn || selectBtn.disabled || /\bsold out\b/i.test(fullText);

        if (departed) {
          sawDeparted = true;
          continue;
        }
        if (soldOut) {
          sawSoldOut = true;
          continue;
        }

        const h4Joined = Array.from(card.querySelectorAll("h4"))
          .map((h) => (h.textContent || "").trim())
          .filter(Boolean)
          .join(" | ");
        const h4Lower = h4Joined.toLowerCase();

        let score = 0;
        const capMatch = h4Lower.match(/(\d+)\s*seat/);
        const capacity = capMatch ? Number.parseInt(capMatch[1], 10) : 0;
        if (capacity > 0 && maxSeatArg > capacity) {
          score -= 1000;
        }

        const exactRoute = `${fromNameArg} - ${toNameArg}`;
        const fullLower = fullText.toLowerCase();
        if (fullLower.includes(exactRoute)) {
          score += 10;
          if (!fullLower.includes(`${exactRoute} -`)) {
            score += 5;
          }
        }

        candidates.push({
          card,
          score,
          summaryText: `${cardTime} | ${h4Joined || "Schedule"}`,
        });
      }

      if (candidates.length === 0) {
        if (sawDeparted) {
          return {
            found: false,
            errorMessage: `Trip at ${normalizedTarget} on ${kimsengDate} has already departed.`,
          };
        }
        if (sawSoldOut) {
          return {
            found: false,
            soldOut: true,
            errorMessage: `Trip at ${normalizedTarget} on ${kimsengDate} is sold out.`,
          };
        }
        return {
          found: false,
          errorMessage: `No active schedule found at ${normalizedTarget} on ${kimsengDate}.`,
        };
      }

      candidates.sort((a, b) => b.score - a.score);
      const winner = candidates[0];
      winner.card.setAttribute("data-ks-match", "true");
      return { found: true, summaryText: winner.summaryText };
    },
    {
      targetTime: booking.departureTime,
      fromNameArg: fromName,
      toNameArg: toName,
      maxSeatArg: maxSeatNum,
      kimsengDate: booking.kimsengDate,
    }
  );
}

async function waitForPageReady(page: Page): Promise<void> {
  await Promise.race([
    page.locator(".ant-card h1").first().waitFor({ state: "visible", timeout: 8000 }),
    page.locator(".ant-empty").first().waitFor({ state: "visible", timeout: 8000 }),
    page.locator("input#username").waitFor({ state: "visible", timeout: 8000 }),
  ]).catch(() => undefined);
}

export interface ExecutionResult {
  status: BookingStatus;
  message: string;
  matchedScheduleText?: string;
  conflictDetails?: SeatConflictInfo[];
  durationMs: number;
}

/**
 * Executes a queued booking on admin.kimsengexpress.com using ONLY route, date, time, and seats.
 * Uses direct REST API calls in headless mode (<2s) or visible Playwright Chromium when Show Browser Window is enabled.
 */
export async function executeKimsengBooking(
  booking: BookingQueueItem,
  options: ExecutionOptions = {},
  deviceId?: string | null
): Promise<ExecutionResult> {
  const startedAt = Date.now();

  if (
    booking.fromId === null ||
    booking.toId === null ||
    !booking.kimsengDate ||
    !booking.departureTime ||
    booking.seats.length === 0
  ) {
    return {
      status: "failed",
      durationMs: Date.now() - startedAt,
      message: "Booking is missing required route, date, time, or seat numbers.",
    };
  }

  const dryRun = Boolean(options.dryRun);
  const headless = options.headless ?? true;
  const scopeKey = resolveDeviceScope(deviceId) ?? ENV_SCOPE_KEY;

  if (headless) {
    return runExclusive(scopeKey, () => executeViaDirectApi(booking, dryRun, startedAt, deviceId));
  }

  // Visual Playwright browser flow when "Show Browser Window" is checked
  return runExclusive(scopeKey, async () => {
    try {
      const { page } = await getWarmPage(false, scopeKey);
      const targetUrl = buildKimsengTicketUrl(
        booking.kimsengDate,
        booking.fromId,
        booking.toId
      );

      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
      await waitForPageReady(page);

      if (page.url().includes("/login")) {
        const loginResult = await attemptStoredOrEnvLogin(page, deviceId);
        if (!loginResult.ok) {
          return {
            status: "failed",
            durationMs: Date.now() - startedAt,
            message: loginResult.error ?? "Authentication required.",
          };
        }
        await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
        await waitForPageReady(page);
      }

      if (page.url().includes("/login")) {
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          message: "Session expired. Click 'Login / Connect Kimseng' in the header first.",
        };
      }

      await saveSessionMeta(undefined, deviceId).catch(() => undefined);

      const scheduleMatch = await selectBestScheduleCardFast(page, booking);
      if (!scheduleMatch.found) {
        if (scheduleMatch.soldOut) {
          const conflictLookup = await lookupBookingConflictsViaApi(booking, deviceId);
          if (conflictLookup.details.length > 0) {
            return {
              status: "conflict",
              durationMs: Date.now() - startedAt,
              matchedScheduleText: conflictLookup.matchedScheduleText,
              conflictDetails: conflictLookup.details,
              message: formatConflictMessage(conflictLookup.details),
            };
          }
        }
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          message: scheduleMatch.errorMessage ?? "No matching schedule found.",
        };
      }

      const matchedScheduleText = scheduleMatch.summaryText;

      await page
        .locator('.ant-card[data-ks-match="true"] button')
        .filter({ hasText: /select seat/i })
        .first()
        .click();

      const modal = page.locator(".ant-modal").filter({ hasText: /seat/i }).first();
      await modal.locator('a[aria-label^="Seat "]').first().waitFor({
        state: "visible",
        timeout: 6000,
      });

      const seatStatuses = await modal.evaluate((modalEl) => {
        const result: Record<string, string> = {};
        const anchors = modalEl.querySelectorAll<HTMLAnchorElement>('a[aria-label^="Seat "]');
        for (const a of anchors) {
          const aria = a.getAttribute("aria-label") || "";
          const m = aria.match(/^Seat\s+([^,]+),\s*(\d+)$/i);
          if (m) {
            result[m[1].trim()] = m[2];
          }
        }
        return result;
      });

      const missingSeats: string[] = [];
      const occupiedSeatNums: string[] = [];
      for (const rawSeat of booking.seats) {
        const seatNum = rawSeat.trim();
        const statusCode = seatStatuses[seatNum];
        if (!statusCode) {
          missingSeats.push(seatNum);
        } else if (statusCode !== "1") {
          occupiedSeatNums.push(seatNum);
        }
      }

      if (occupiedSeatNums.length > 0) {
        await modal.locator("button.ant-modal-close").first().click().catch(() => undefined);
        const conflictLookup = await lookupBookingConflictsViaApi(booking, deviceId);
        if (conflictLookup.details.length > 0) {
          const missingSuffix =
            missingSeats.length > 0 ? ` (Seat ${missingSeats.join(", ")} not found)` : "";
          return {
            status: "conflict",
            durationMs: Date.now() - startedAt,
            matchedScheduleText,
            conflictDetails: conflictLookup.details,
            message: `${formatConflictMessage(conflictLookup.details)}${missingSuffix}`,
          };
        }
        return {
          status: "conflict",
          durationMs: Date.now() - startedAt,
          matchedScheduleText,
          message: `Seat ${occupiedSeatNums.join(", ")} already booked/unavailable.`,
        };
      }

      if (missingSeats.length > 0) {
        await modal.locator("button.ant-modal-close").first().click().catch(() => undefined);
        return {
          status: "conflict",
          durationMs: Date.now() - startedAt,
          matchedScheduleText,
          message: `Seat(s) ${missingSeats.join(", ")} do not exist on ${matchedScheduleText}.`,
        };
      }

      const clickedLocators: Locator[] = [];
      for (const rawSeat of booking.seats) {
        const seatNum = rawSeat.trim();
        const seatLocator = modal
          .locator(`a[aria-label="Seat ${escapeCssAttr(seatNum)}, 1"]`)
          .first();
        await seatLocator.click();
        clickedLocators.push(seatLocator);
      }

      const submitButton = modal.locator('button[type="submit"]').first();
      await submitButton.waitFor({ state: "visible", timeout: 5000 });

      if (dryRun) {
        await page.waitForTimeout(1000);
        for (const loc of clickedLocators) {
          await loc.click().catch(() => undefined);
        }
        await modal.locator("button.ant-modal-close").first().click().catch(() => undefined);
        const durationMs = Date.now() - startedAt;
        return {
          status: "dry_run_ok",
          durationMs,
          matchedScheduleText,
          message: `Dry run OK in ${(durationMs / 1000).toFixed(2)}s: seat(s) [${booking.seats.join(
            ", "
          )}] available on ${matchedScheduleText}.`,
        };
      }

      const responsePromise = page
        .waitForResponse(
          (res) =>
            res.request().method() === "POST" &&
            res.url().startsWith(`${KIMSENG_BASE_URL}/api/`) &&
            !res.url().includes("/company/v1/domain"),
          { timeout: 10000 }
        )
        .catch(() => null);

      await submitButton.click();
      const apiRes = await responsePromise;

      if (apiRes && !apiRes.ok()) {
        const body = await apiRes.text().catch(() => "");
        await modal.locator("button.ant-modal-close").first().click().catch(() => undefined);
        const rejectionPrefix = `Kimseng portal rejected booking (HTTP ${apiRes.status()}${
          body ? `: ${body.slice(0, 140)}` : ""
        })`;
        const conflictLookup = await lookupBookingConflictsViaApi(booking);
        if (conflictLookup.details.length > 0) {
          return {
            status: "conflict",
            durationMs: Date.now() - startedAt,
            matchedScheduleText,
            conflictDetails: conflictLookup.details,
            message: formatConflictMessage(conflictLookup.details, rejectionPrefix),
          };
        }
        return {
          status: "failed",
          durationMs: Date.now() - startedAt,
          matchedScheduleText,
          message: `${rejectionPrefix}.`,
        };
      }

      if (!apiRes) {
        const errorNotice = await page
          .locator(".ant-message-error, .ant-notification-notice-error")
          .first()
          .innerText({ timeout: 500 })
          .catch(() => "");
        if (errorNotice.trim()) {
          const prefix = `Portal error: ${errorNotice.trim()}`;
          const conflictLookup = await lookupBookingConflictsViaApi(booking);
          if (conflictLookup.details.length > 0) {
            return {
              status: "conflict",
              durationMs: Date.now() - startedAt,
              matchedScheduleText,
              conflictDetails: conflictLookup.details,
              message: formatConflictMessage(conflictLookup.details, prefix),
            };
          }
          return {
            status: "failed",
            durationMs: Date.now() - startedAt,
            matchedScheduleText,
            message: prefix,
          };
        }
      }

      const durationMs = Date.now() - startedAt;
      return {
        status: "booked",
        durationMs,
        matchedScheduleText,
        message: `Booked seat(s) [${booking.seats.join(", ")}] in ${(durationMs / 1000).toFixed(
          2
        )}s on ${matchedScheduleText}.`,
      };
    } catch (error) {
      return {
        status: "failed",
        durationMs: Date.now() - startedAt,
        message:
          error instanceof Error
            ? `Automation error: ${error.message}`
            : "Unknown Playwright automation error.",
      };
    }
  });
}

interface RawKimsengBookingItem {
  id: number | string;
  amount?: number;
  departureAt?: string;
  status?: number;
  createdAt?: number;
  seat?: { seatNumber?: string | null } | null;
  fromStop?: { id?: number | string; name?: string } | string | null;
  toStop?: { id?: number | string; name?: string } | string | null;
  booking?: {
    id?: string | number;
    bookingNo?: string;
    date?: string;
    departureAt?: string;
    fromLocation?: { id?: number | string; name?: string } | string | null;
    toLocation?: { id?: number | string; name?: string } | string | null;
    status?: number;
    paymentStatus?: number;
    createdAt?: number;
  } | null;
}

function readLocName(val: { name?: string } | string | null | undefined): string {
  if (!val) return "";
  if (typeof val === "string") return val;
  return val.name ?? "";
}

function readLocId(val: { id?: number | string } | string | null | undefined): number | null {
  if (!val || typeof val === "string") return null;
  const parsed = Number(val.id);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function formatApiBookingDate(rawDate: string | undefined): string {
  if (!rawDate) return "";
  const m = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return rawDate;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Fetches recent live ticket booking transactions from admin.kimsengexpress.com.
 */
export async function fetchLiveTransactions(
  limit = 30,
  deviceId?: string | null
): Promise<{
  ok: boolean;
  transactions: LiveKimsengTransaction[];
  message?: string;
}> {
  const auth = await ensureApiSession(deviceId);
  if (!auth.ok) {
    return { ok: false, transactions: [], message: auth.message };
  }

  try {
    const res = await fetchKimsengJson<{
      data?: RawKimsengBookingItem[];
      message?: string;
    }>(`/api/booking/v1/list?limit=${limit}&offset=0`, auth.session, deviceId);

    if (res.status < 200 || res.status >= 300) {
      return {
        ok: false,
        transactions: [],
        message: res.data?.message || `HTTP ${res.status}`,
      };
    }

    const rows = Array.isArray(res.data?.data) ? res.data.data : [];
    const grouped = new Map<string, LiveKimsengTransaction>();

    for (const row of rows) {
      const b = row.booking;
      const groupKey = String(b?.id ?? row.id);
      const seatNum = row.seat?.seatNumber?.trim();
      const amount = typeof row.amount === "number" ? row.amount : 0;

      const existing = grouped.get(groupKey);
      if (existing) {
        if (seatNum && !existing.seats.includes(seatNum)) {
          existing.seats.push(seatNum);
        }
        existing.totalAmount += amount;
        continue;
      }

      const fromLocation = readLocName(b?.fromLocation) || readLocName(row.fromStop);
      const toLocation = readLocName(b?.toLocation) || readLocName(row.toStop);
      const departureDate = formatApiBookingDate(b?.date);
      const fromId =
        readLocId(b?.fromLocation) ?? readLocId(row.fromStop) ?? resolveLocationId(fromLocation);
      const toId =
        readLocId(b?.toLocation) ?? readLocId(row.toStop) ?? resolveLocationId(toLocation);

      grouped.set(groupKey, {
        bookingId: groupKey,
        bookingNo: b?.bookingNo || `#${groupKey}`,
        fromLocation,
        toLocation,
        departureDate,
        departureTime: row.departureAt || b?.departureAt || "",
        seats: seatNum ? [seatNum] : [],
        totalAmount: amount,
        status: typeof b?.status === "number" ? b.status : (row.status ?? 0),
        paymentStatus: typeof b?.paymentStatus === "number" ? b.paymentStatus : 0,
        createdAt: typeof b?.createdAt === "number" ? b.createdAt : (row.createdAt ?? 0),
        targetUrl: buildKimsengTicketUrl(departureDate, fromId, toId),
      });
    }

    return {
      ok: true,
      transactions: Array.from(grouped.values()),
    };
  } catch (error) {
    return {
      ok: false,
      transactions: [],
      message:
        error instanceof Error ? error.message : "Failed to fetch live transactions.",
    };
  }
}
