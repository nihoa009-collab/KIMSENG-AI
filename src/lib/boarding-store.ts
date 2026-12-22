import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getAppState,
  getCurrentPhnomPenhYearMonth,
  isDatabaseConfigured,
  pruneExpiredMonthlyBoardingStates,
  scheduleAutoPruneIfNeeded,
  setAppState,
} from "@/lib/db";
import type {
  BoardingGridResponse,
  BoardingSeatData,
  BoardingSheetAnnotations,
  BoardingTripOption,
  SeatCheckInStatus,
} from "@/types/boarding";

const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const DATA_DIR = path.join(BASE_RUNTIME_DIR, "data");
const BOARDING_STORE_PATH = path.join(DATA_DIR, "boarding-sheets.json");
const BOARDING_GRIDS_STORE_PATH = path.join(DATA_DIR, "boarding-grids.json");

export const SHEET_KEY_REGEX = /^[a-zA-Z0-9:_-]{4,120}$/;

const MAX_CELL_KEYS = 40;
const MAX_LOCAL_SHEETS = 200;
const MAX_LOCAL_GRIDS = 2000;
const MAX_GRID_CACHE = 150;
const MAX_DAY_TRIPS_CACHE = 120;
const MONTHLY_CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
const ROUTE_TEMPLATE_TTL_MS = 30 * 60 * 1000;

export interface BoardingGridSnapshot {
  sheetKey: string;
  savedAt: string;
  contentHash: string;
  originId: number;
  destinationId: number;
  originName: string;
  destinationName: string;
  bookmebusDate: string;
  isoDate: string;
  selectedTrip: BoardingTripOption;
  vehicleType: string;
  plateNumber: string;
  driverSummary: string;
  checkInState: string;
  rows: number;
  cols: number;
  cells: Array<Array<BoardingSeatData | null>>;
}

interface DayTripsRecord {
  savedAt: string;
  contentHash: string;
  trips: BoardingTripOption[];
}

interface RouteTemplateRecord {
  savedAt: number;
  trips: BoardingTripOption[];
}

const globalForBoarding = globalThis as typeof globalThis & {
  __ksBoardingMonthCheck?: { yearMonth: string; checkedAt: number };
  __ksBoardingGridCache?: Map<string, BoardingGridSnapshot>;
  __ksBoardingDayTripsCache?: Map<string, DayTripsRecord>;
  __ksBoardingRouteTemplateCache?: Map<string, RouteTemplateRecord>;
};

function getGridCache(): Map<string, BoardingGridSnapshot> {
  if (!globalForBoarding.__ksBoardingGridCache) {
    globalForBoarding.__ksBoardingGridCache = new Map();
  }
  return globalForBoarding.__ksBoardingGridCache;
}

function getDayTripsCache(): Map<string, DayTripsRecord> {
  if (!globalForBoarding.__ksBoardingDayTripsCache) {
    globalForBoarding.__ksBoardingDayTripsCache = new Map();
  }
  return globalForBoarding.__ksBoardingDayTripsCache;
}

function getRouteTemplateCache(): Map<string, RouteTemplateRecord> {
  if (!globalForBoarding.__ksBoardingRouteTemplateCache) {
    globalForBoarding.__ksBoardingRouteTemplateCache = new Map();
  }
  return globalForBoarding.__ksBoardingRouteTemplateCache;
}

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function extractYearMonthFromBmbKey(key: string): string | null {
  const match = key.match(/bmb:(\d{4}-\d{2})(?:-\d{2})?:/);
  return match?.[1] ?? null;
}

let boardingStoreLock: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = boardingStoreLock.then(fn, fn);
  boardingStoreLock = next.catch(() => undefined);
  return next;
}

export function isValidSheetKey(key: string | null | undefined): key is string {
  return typeof key === "string" && SHEET_KEY_REGEX.test(key);
}

export function sanitizeBoardingAnnotations(
  sheetKey: string,
  raw: Partial<BoardingSheetAnnotations> | null | undefined
): BoardingSheetAnnotations {
  const seatStatuses: Record<string, SeatCheckInStatus> = {};
  if (raw?.seatStatuses && typeof raw.seatStatuses === "object") {
    for (const [seatLabel, status] of Object.entries(raw.seatStatuses).slice(0, MAX_CELL_KEYS)) {
      if (
        /^[A-Za-z0-9_-]{1,20}$/.test(seatLabel) &&
        (status === "present" ||
          status === "en_route" ||
          status === "went_early" ||
          status === "no_show")
      ) {
        seatStatuses[seatLabel] = status;
      }
    }
  } else if (raw?.checkedSeats && typeof raw.checkedSeats === "object") {
    for (const [seatLabel, checked] of Object.entries(raw.checkedSeats).slice(0, MAX_CELL_KEYS)) {
      if (/^[A-Za-z0-9_-]{1,20}$/.test(seatLabel) && checked === true) {
        seatStatuses[seatLabel] = "present";
      }
    }
  }

  const checkedSeats: Record<string, boolean> = {};
  for (const [seatLabel, status] of Object.entries(seatStatuses)) {
    if (status === "present") {
      checkedSeats[seatLabel] = true;
    }
  }

  const updatedAtRaw =
    typeof raw?.updatedAt === "string" && !Number.isNaN(Date.parse(raw.updatedAt))
      ? raw.updatedAt
      : new Date().toISOString();

  const driverNote =
    typeof raw?.driverNote === "string" ? raw.driverNote.trim().slice(0, 160) : "";
  const plateOverride =
    typeof raw?.plateOverride === "string" ? raw.plateOverride.trim().slice(0, 40) : "";
  const cashOrTripNote =
    typeof raw?.cashOrTripNote === "string" ? raw.cashOrTripNote.trim().slice(0, 240) : "";

  const descriptionOverrides: Record<string, string> = {};
  if (raw?.descriptionOverrides && typeof raw.descriptionOverrides === "object") {
    for (const [key, value] of Object.entries(raw.descriptionOverrides).slice(0, MAX_CELL_KEYS)) {
      if (/^(?:res|seat):[A-Za-z0-9_-]{1,32}$/.test(key) && typeof value === "string") {
        descriptionOverrides[key] = value.replace(/\r\n/g, "\n").trim().slice(0, 600);
      }
    }
  }

  return {
    sheetKey,
    updatedAt: updatedAtRaw,
    checkedSeats,
    seatStatuses,
    ...(Object.keys(descriptionOverrides).length > 0 ? { descriptionOverrides } : {}),
    ...(driverNote ? { driverNote } : {}),
    ...(plateOverride ? { plateOverride } : {}),
    ...(cashOrTripNote ? { cashOrTripNote } : {}),
  };
}

function dbStateKey(sheetKey: string): string {
  return `boarding_sheet:${sheetKey}`;
}

async function readLocalStoreUnlocked(): Promise<Record<string, BoardingSheetAnnotations>> {
  try {
    const raw = await fs.readFile(BOARDING_STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, BoardingSheetAnnotations>)
      : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

async function writeLocalStoreUnlocked(
  store: Record<string, BoardingSheetAnnotations>
): Promise<void> {
  const entries = Object.entries(store).sort((a, b) =>
    (b[1]?.updatedAt ?? "").localeCompare(a[1]?.updatedAt ?? "")
  );
  const capped = Object.fromEntries(entries.slice(0, MAX_LOCAL_SHEETS));

  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${BOARDING_STORE_PATH}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(capped, null, 2), "utf8");
  await fs.rename(tempPath, BOARDING_STORE_PATH);
}

async function readLocalJsonStoreUnlocked<T>(filePath: string): Promise<Record<string, T>> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, T>)
      : {};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

async function writeLocalJsonStoreUnlocked<T>(
  filePath: string,
  store: Record<string, T>,
  maxEntries: number,
  getSortKey: (item: T) => string
): Promise<void> {
  const entries = Object.entries(store).sort((a, b) =>
    getSortKey(b[1]).localeCompare(getSortKey(a[1]))
  );
  const capped = Object.fromEntries(entries.slice(0, maxEntries));

  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${filePath}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(capped), "utf8");
  await fs.rename(tempPath, filePath);
}

/**
 * Erases boarding sheets, seat-grid snapshots, and trip lists from finished calendar months.
 * Runs immediately on month rollover (Asia/Phnom_Penh) and at most once every 10 minutes otherwise.
 */
export async function ensureMonthlyBoardingCleanup(): Promise<void> {
  const currentYearMonth = getCurrentPhnomPenhYearMonth();
  const now = Date.now();
  const prev = globalForBoarding.__ksBoardingMonthCheck;
  if (
    prev &&
    prev.yearMonth === currentYearMonth &&
    now - prev.checkedAt < MONTHLY_CLEANUP_INTERVAL_MS
  ) {
    return;
  }
  globalForBoarding.__ksBoardingMonthCheck = { yearMonth: currentYearMonth, checkedAt: now };

  // Drop expired entries from in-memory caches immediately
  for (const key of getGridCache().keys()) {
    const ym = extractYearMonthFromBmbKey(key);
    if (ym && ym < currentYearMonth) getGridCache().delete(key);
  }
  for (const key of getDayTripsCache().keys()) {
    const ym = extractYearMonthFromBmbKey(key);
    if (ym && ym < currentYearMonth) getDayTripsCache().delete(key);
  }
  for (const key of getRouteTemplateCache().keys()) {
    const ym = extractYearMonthFromBmbKey(key);
    if (ym && ym < currentYearMonth) getRouteTemplateCache().delete(key);
  }

  if (isDatabaseConfigured()) {
    await pruneExpiredMonthlyBoardingStates(currentYearMonth).catch(() => 0);
    return;
  }

  await withLock(async () => {
    const sheets = await readLocalStoreUnlocked();
    let sheetsDirty = false;
    for (const key of Object.keys(sheets)) {
      const ym = extractYearMonthFromBmbKey(key);
      if (ym && ym < currentYearMonth) {
        delete sheets[key];
        sheetsDirty = true;
      }
    }
    if (sheetsDirty) {
      await writeLocalStoreUnlocked(sheets);
    }

    const grids = await readLocalJsonStoreUnlocked<unknown>(BOARDING_GRIDS_STORE_PATH);
    let gridsDirty = false;
    for (const key of Object.keys(grids)) {
      const ym = extractYearMonthFromBmbKey(key);
      if (ym && ym < currentYearMonth) {
        delete grids[key];
        gridsDirty = true;
      }
    }
    if (gridsDirty) {
      await writeLocalJsonStoreUnlocked(BOARDING_GRIDS_STORE_PATH, grids, MAX_LOCAL_GRIDS, (v) =>
        typeof v === "object" && v && "savedAt" in v ? String((v as { savedAt?: unknown }).savedAt ?? "") : ""
      );
    }
  }).catch(() => undefined);
}

export async function getBoardingSheetAnnotations(
  sheetKey: string
): Promise<BoardingSheetAnnotations> {
  if (!isValidSheetKey(sheetKey)) {
    return sanitizeBoardingAnnotations("", null);
  }

  await ensureMonthlyBoardingCleanup();
  const ym = extractYearMonthFromBmbKey(sheetKey);
  if (ym && ym < getCurrentPhnomPenhYearMonth()) {
    return sanitizeBoardingAnnotations(sheetKey, null);
  }

  if (isDatabaseConfigured()) {
    const stored = await getAppState<Partial<BoardingSheetAnnotations>>(dbStateKey(sheetKey));
    return sanitizeBoardingAnnotations(sheetKey, stored);
  }

  return withLock(async () => {
    const store = await readLocalStoreUnlocked();
    return sanitizeBoardingAnnotations(sheetKey, store[sheetKey]);
  });
}

export async function saveBoardingSheetAnnotations(
  sheetKey: string,
  patch: Partial<BoardingSheetAnnotations>
): Promise<BoardingSheetAnnotations> {
  if (!isValidSheetKey(sheetKey)) {
    throw new Error("Invalid boarding sheetKey.");
  }

  await ensureMonthlyBoardingCleanup();
  const ym = extractYearMonthFromBmbKey(sheetKey);
  if (ym && ym < getCurrentPhnomPenhYearMonth()) {
    return sanitizeBoardingAnnotations(sheetKey, null);
  }

  const next = sanitizeBoardingAnnotations(sheetKey, {
    checkedSeats: patch.checkedSeats,
    seatStatuses: patch.seatStatuses,
    descriptionOverrides: patch.descriptionOverrides,
    driverNote: patch.driverNote,
    plateOverride: patch.plateOverride,
    cashOrTripNote: patch.cashOrTripNote,
    updatedAt: new Date().toISOString(),
  });

  if (isDatabaseConfigured()) {
    await setAppState(dbStateKey(sheetKey), next);
    scheduleAutoPruneIfNeeded();
    return next;
  }

  return withLock(async () => {
    const store = await readLocalStoreUnlocked();
    store[sheetKey] = next;
    await writeLocalStoreUnlocked(store);
    return next;
  });
}

function gridDbKey(sheetKey: string): string {
  return `boarding_grid:${sheetKey}`;
}

function dayTripsDbKey(isoDate: string, originId: number, destinationId: number): string {
  return `boarding_day_trips:bmb:${isoDate}:${originId}:${destinationId}`;
}

function routeTemplateDbKey(yearMonth: string, originId: number, destinationId: number): string {
  return `boarding_route_trips:bmb:${yearMonth}:${originId}:${destinationId}`;
}

export function computeBoardingGridContentHash(grid: {
  plateNumber: string;
  driverSummary: string;
  checkInState: string;
  cells: Array<Array<BoardingSeatData | null>>;
}): string {
  const seatParts: string[] = [];
  for (const row of grid.cells) {
    for (const cell of row) {
      if (!cell) continue;
      seatParts.push(`${cell.label}:${cell.fingerprint}`);
    }
  }
  return [grid.plateNumber, grid.driverSummary, grid.checkInState, ...seatParts].join("||");
}

function computeTripsHash(trips: BoardingTripOption[]): string {
  return trips
    .map((t) => `${t.tripId}:${t.departureTime}:${t.fromStopId}:${t.toStopId}:${t.vehicleName}`)
    .join("|");
}

export async function getBoardingGridSnapshot(
  sheetKey: string
): Promise<BoardingGridSnapshot | null> {
  if (!isValidSheetKey(sheetKey)) return null;
  const ym = extractYearMonthFromBmbKey(sheetKey);
  if (ym && ym < getCurrentPhnomPenhYearMonth()) return null;

  const cached = getGridCache().get(sheetKey);
  if (cached) return cached;

  let stored: BoardingGridSnapshot | null = null;
  if (isDatabaseConfigured()) {
    stored = await getAppState<BoardingGridSnapshot>(gridDbKey(sheetKey));
  } else {
    stored = await withLock(async () => {
      const store = await readLocalJsonStoreUnlocked<BoardingGridSnapshot>(
        BOARDING_GRIDS_STORE_PATH
      );
      return store[gridDbKey(sheetKey)] ?? null;
    });
  }

  if (stored && stored.cells) {
    setBoundedCache(getGridCache(), sheetKey, stored, MAX_GRID_CACHE);
  }
  return stored;
}

export async function saveBoardingGridSnapshotIfChanged(
  sheetKey: string,
  grid: BoardingGridResponse
): Promise<void> {
  if (!isValidSheetKey(sheetKey) || !grid.selectedTrip || grid.cells.length === 0) return;
  const ym = extractYearMonthFromBmbKey(sheetKey);
  if (ym && ym < getCurrentPhnomPenhYearMonth()) return;

  const contentHash = computeBoardingGridContentHash(grid);
  const existing = await getBoardingGridSnapshot(sheetKey);
  if (existing && existing.contentHash === contentHash) {
    return;
  }

  const snapshot: BoardingGridSnapshot = {
    sheetKey,
    savedAt: new Date().toISOString(),
    contentHash,
    originId: grid.originId,
    destinationId: grid.destinationId,
    originName: grid.originName,
    destinationName: grid.destinationName,
    bookmebusDate: grid.bookmebusDate,
    isoDate: grid.isoDate,
    selectedTrip: grid.selectedTrip,
    vehicleType: grid.vehicleType,
    plateNumber: grid.plateNumber,
    driverSummary: grid.driverSummary,
    checkInState: grid.checkInState,
    rows: grid.rows,
    cols: grid.cols,
    cells: grid.cells,
  };

  setBoundedCache(getGridCache(), sheetKey, snapshot, MAX_GRID_CACHE);

  if (isDatabaseConfigured()) {
    await setAppState(gridDbKey(sheetKey), snapshot);
    scheduleAutoPruneIfNeeded();
    return;
  }

  await withLock(async () => {
    const store = await readLocalJsonStoreUnlocked<BoardingGridSnapshot>(BOARDING_GRIDS_STORE_PATH);
    store[gridDbKey(sheetKey)] = snapshot;
    await writeLocalJsonStoreUnlocked(
      BOARDING_GRIDS_STORE_PATH,
      store,
      MAX_LOCAL_GRIDS,
      (v) => v?.savedAt ?? ""
    );
  });
}

/**
 * Preserves occupied seats & check-in metadata from the saved monthly snapshot
 * when BookMeBus expires/blanks seats after a trip has departed.
 */
export function mergeDepartedGridWithSnapshot(
  liveGrid: BoardingGridResponse,
  snapshot: BoardingGridSnapshot
): BoardingGridResponse {
  const savedSeats = new Map<string, BoardingSeatData>();
  for (const row of snapshot.cells) {
    for (const seat of row) {
      if (seat && seat.status !== "blank") {
        savedSeats.set(seat.label, seat);
      }
    }
  }

  const mergedCells = liveGrid.cells.map((row) =>
    row.map((liveSeat) => {
      if (!liveSeat) return null;
      if (liveSeat.status === "blank") {
        const saved = savedSeats.get(liveSeat.label);
        if (saved) return saved;
      }
      return liveSeat;
    })
  );

  return {
    ...liveGrid,
    plateNumber: liveGrid.plateNumber || snapshot.plateNumber,
    driverSummary: liveGrid.driverSummary || snapshot.driverSummary,
    checkInState: liveGrid.checkInState || snapshot.checkInState,
    cells: mergedCells,
  };
}

export async function getSavedDayTrips(
  isoDate: string,
  originId: number,
  destinationId: number
): Promise<BoardingTripOption[]> {
  const key = dayTripsDbKey(isoDate, originId, destinationId);
  const ym = extractYearMonthFromBmbKey(key);
  if (ym && ym < getCurrentPhnomPenhYearMonth()) return [];

  const cached = getDayTripsCache().get(key);
  if (cached) return cached.trips;

  let record: DayTripsRecord | null = null;
  if (isDatabaseConfigured()) {
    record = await getAppState<DayTripsRecord>(key);
  } else {
    record = await withLock(async () => {
      const store = await readLocalJsonStoreUnlocked<DayTripsRecord>(BOARDING_GRIDS_STORE_PATH);
      return store[key] ?? null;
    });
  }

  if (record && Array.isArray(record.trips)) {
    setBoundedCache(getDayTripsCache(), key, record, MAX_DAY_TRIPS_CACHE);
    return record.trips;
  }
  return [];
}

export async function saveDayTripsIfChanged(
  isoDate: string,
  originId: number,
  destinationId: number,
  trips: BoardingTripOption[]
): Promise<void> {
  if (trips.length === 0) return;
  const key = dayTripsDbKey(isoDate, originId, destinationId);
  const ym = extractYearMonthFromBmbKey(key);
  if (ym && ym < getCurrentPhnomPenhYearMonth()) return;

  const contentHash = computeTripsHash(trips);
  const existing = getDayTripsCache().get(key);
  if (existing && existing.contentHash === contentHash) {
    return;
  }

  const record: DayTripsRecord = {
    savedAt: new Date().toISOString(),
    contentHash,
    trips,
  };
  setBoundedCache(getDayTripsCache(), key, record, MAX_DAY_TRIPS_CACHE);

  if (isDatabaseConfigured()) {
    const stored = await getAppState<DayTripsRecord>(key);
    if (stored && stored.contentHash === contentHash) {
      setBoundedCache(getDayTripsCache(), key, stored, MAX_DAY_TRIPS_CACHE);
      return;
    }
    await setAppState(key, record);
    return;
  }

  await withLock(async () => {
    const store = await readLocalJsonStoreUnlocked<DayTripsRecord>(BOARDING_GRIDS_STORE_PATH);
    if (store[key]?.contentHash === contentHash) return;
    store[key] = record;
    await writeLocalJsonStoreUnlocked(
      BOARDING_GRIDS_STORE_PATH,
      store,
      MAX_LOCAL_GRIDS,
      (v) => v?.savedAt ?? ""
    );
  });
}

export async function getCachedRouteTemplateTrips(
  yearMonth: string,
  originId: number,
  destinationId: number
): Promise<BoardingTripOption[] | null> {
  const key = routeTemplateDbKey(yearMonth, originId, destinationId);
  const cached = getRouteTemplateCache().get(key);
  if (cached && Date.now() - cached.savedAt < ROUTE_TEMPLATE_TTL_MS) {
    return cached.trips;
  }

  if (isDatabaseConfigured()) {
    const stored = await getAppState<RouteTemplateRecord>(key);
    if (stored && Array.isArray(stored.trips) && stored.trips.length > 0) {
      if (Date.now() - (stored.savedAt || 0) < ROUTE_TEMPLATE_TTL_MS) {
        setBoundedCache(getRouteTemplateCache(), key, stored, MAX_DAY_TRIPS_CACHE);
        return stored.trips;
      }
    }
  }
  return null;
}

export async function saveRouteTemplateTrips(
  yearMonth: string,
  originId: number,
  destinationId: number,
  trips: BoardingTripOption[]
): Promise<void> {
  if (trips.length === 0) return;
  const key = routeTemplateDbKey(yearMonth, originId, destinationId);
  const record: RouteTemplateRecord = {
    savedAt: Date.now(),
    trips,
  };
  setBoundedCache(getRouteTemplateCache(), key, record, MAX_DAY_TRIPS_CACHE);

  if (isDatabaseConfigured()) {
    await setAppState(key, record);
  }
}
