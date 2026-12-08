import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { getLocationName } from "@/constants/routes";
import {
  MAX_HIDDEN_TX_IDS,
  deleteAppState,
  ensureDbSchema,
  getAppState,
  getSql,
  isDatabaseConfigured,
  parseJsonColumn,
  scheduleAutoPruneIfNeeded,
  setAppState,
} from "@/lib/db";
import { buildKimsengTicketUrl } from "@/lib/utils";
import type {
  BookingQueueItem,
  LiveKimsengTransaction,
  ParsedTelegramBooking,
  SeatConflictInfo,
} from "@/types/booking";

const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const DATA_DIR = path.join(BASE_RUNTIME_DIR, "data");
const STORE_PATH = path.join(DATA_DIR, "bookings.json");
const TX_CLEAR_PATH = path.join(DATA_DIR, "transactions-cleared.json");

let storeLock: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = storeLock.then(fn, fn);
  storeLock = next.catch(() => undefined);
  return next;
}

function normalizeStoredItem(raw: Record<string, unknown>): BookingQueueItem {
  const fromId = typeof raw.fromId === "number" ? raw.fromId : null;
  const toId = typeof raw.toId === "number" ? raw.toId : null;
  const fromRaw = typeof raw.fromRaw === "string" ? raw.fromRaw : "";
  const toRaw = typeof raw.toRaw === "string" ? raw.toRaw : "";
  const kimsengDate = typeof raw.kimsengDate === "string" ? raw.kimsengDate : "";
  const departureTime = typeof raw.departureTime === "string" ? raw.departureTime : "";
  const seats = Array.isArray(raw.seats)
    ? raw.seats.map((s) => String(s).trim()).filter(Boolean)
    : [];

  return {
    rawText: typeof raw.rawText === "string" ? raw.rawText : "",
    fromRaw,
    toRaw,
    fromId,
    toId,
    kimsengDate,
    departureTime,
    seats,
    warnings: buildWarningsForItem({
      fromId,
      fromRaw,
      toId,
      toRaw,
      kimsengDate,
      departureTime,
      seats,
    }),
    id: typeof raw.id === "string" ? raw.id : crypto.randomUUID(),
    status: (raw.status as BookingQueueItem["status"]) ?? "queued",
    createdAt:
      typeof raw.createdAt === "string" ? raw.createdAt : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
    statusMessage: typeof raw.statusMessage === "string" ? raw.statusMessage : undefined,
    matchedScheduleText:
      typeof raw.matchedScheduleText === "string" ? raw.matchedScheduleText : undefined,
    durationMs: typeof raw.durationMs === "number" ? raw.durationMs : undefined,
    conflictDetails: Array.isArray(raw.conflictDetails)
      ? raw.conflictDetails
          .filter(
            (entry): entry is Record<string, unknown> =>
              Boolean(entry) && typeof entry === "object"
          )
          .map(
            (entry): SeatConflictInfo => ({
              seat: typeof entry.seat === "string" ? entry.seat : String(entry.seat ?? ""),
              label: typeof entry.label === "string" ? entry.label : "Unknown",
              phoneNumber:
                typeof entry.phoneNumber === "string" && entry.phoneNumber.trim()
                  ? entry.phoneNumber.trim()
                  : undefined,
              displayText:
                typeof entry.displayText === "string"
                  ? entry.displayText
                  : typeof entry.label === "string"
                    ? entry.label
                    : "Unknown",
              createdByRaw:
                typeof entry.createdByRaw === "string" && entry.createdByRaw.trim()
                  ? entry.createdByRaw.trim()
                  : undefined,
              ticketId:
                typeof entry.ticketId === "string" && entry.ticketId.trim()
                  ? entry.ticketId.trim()
                  : undefined,
            })
          )
          .filter((entry) => entry.seat.length > 0 && entry.label.length > 0)
      : undefined,
    targetUrl: buildKimsengTicketUrl(kimsengDate, fromId, toId, departureTime),
  };
}

async function readStoreUnlocked(): Promise<BookingQueueItem[]> {
  try {
    const raw = await fs.readFile(STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => normalizeStoredItem(item as Record<string, unknown>));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function writeStoreUnlocked(items: BookingQueueItem[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${STORE_PATH}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(items, null, 2), "utf8");
  await fs.rename(tempPath, STORE_PATH);
}

function buildWarningsForItem(
  item: Pick<
    BookingQueueItem,
    "fromId" | "fromRaw" | "toId" | "toRaw" | "kimsengDate" | "departureTime" | "seats"
  >
): string[] {
  const warnings: string[] = [];

  if (item.fromId === null) {
    warnings.push(item.fromRaw ? `Unrecognized origin: "${item.fromRaw}"` : "Missing origin city");
  }
  if (item.toId === null) {
    warnings.push(item.toRaw ? `Unrecognized destination: "${item.toRaw}"` : "Missing destination city");
  }
  if (!item.kimsengDate || !/^\d{2}-\d{2}-\d{4}$/.test(item.kimsengDate)) {
    warnings.push("Missing or invalid departure date (expected DD-MM-YYYY)");
  }
  if (!item.departureTime) {
    warnings.push("Missing or invalid departure time");
  }
  if (item.seats.length === 0) {
    warnings.push("No seat numbers found");
  }

  return warnings;
}

const TX_CLEAR_STATE_KEY = "kimseng_tx_clear";

/**
 * Lists all bookings currently in the queue (Neon Postgres when configured, else local JSON).
 */
export async function listBookings(limit = 100): Promise<BookingQueueItem[]> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`
      SELECT payload
      FROM ks_kimseng_bookings
      ORDER BY created_at DESC
      LIMIT ${limit}
    `;
    return rows.map((row) =>
      normalizeStoredItem(parseJsonColumn<Record<string, unknown>>(row.payload))
    );
  }
  return withLock(() => readStoreUnlocked());
}

/**
 * Finds a single booking in the queue by ID.
 */
export async function getBookingById(id: string): Promise<BookingQueueItem | null> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`SELECT payload FROM ks_kimseng_bookings WHERE id = ${id} LIMIT 1`;
    if (rows.length === 0) return null;
    return normalizeStoredItem(parseJsonColumn<Record<string, unknown>>(rows[0].payload));
  }
  return withLock(async () => {
    const items = await readStoreUnlocked();
    return items.find((item) => item.id === id) ?? null;
  });
}

/**
 * Adds newly parsed Telegram/Reservation bookings to the queue.
 */
export async function addBookings(parsedList: ParsedTelegramBooking[]): Promise<BookingQueueItem[]> {
  const now = new Date().toISOString();
  const added: BookingQueueItem[] = parsedList.map((parsed) => ({
    ...parsed,
    id: crypto.randomUUID(),
    status: "queued",
    createdAt: now,
    updatedAt: now,
    targetUrl: buildKimsengTicketUrl(
      parsed.kimsengDate,
      parsed.fromId,
      parsed.toId,
      parsed.departureTime
    ),
  }));

  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    await Promise.all(
      added.map((item) => {
        const payload = JSON.stringify(item);
        return sql`
          INSERT INTO ks_kimseng_bookings (id, status, created_at, updated_at, payload)
          VALUES (${item.id}, ${item.status}, ${item.createdAt}::timestamptz, ${item.updatedAt}::timestamptz, ${payload}::jsonb)
        `;
      })
    );
    scheduleAutoPruneIfNeeded();
    return added;
  }

  return withLock(async () => {
    const existing = await readStoreUnlocked();
    const next = [...added, ...existing];
    await writeStoreUnlocked(next);
    return added;
  });
}

export type BookingPatch = Partial<
  Pick<
    BookingQueueItem,
    | "fromId"
    | "toId"
    | "kimsengDate"
    | "departureTime"
    | "seats"
    | "status"
    | "statusMessage"
    | "matchedScheduleText"
    | "durationMs"
    | "conflictDetails"
  >
>;

function applyBookingPatch(current: BookingQueueItem, patch: BookingPatch): BookingQueueItem {
  const hasFieldEdit =
    patch.fromId !== undefined ||
    patch.toId !== undefined ||
    patch.kimsengDate !== undefined ||
    patch.departureTime !== undefined ||
    patch.seats !== undefined;

  const fromId = patch.fromId !== undefined ? patch.fromId : current.fromId;
  const toId = patch.toId !== undefined ? patch.toId : current.toId;
  const fromRaw = patch.fromId !== undefined ? getLocationName(fromId) : current.fromRaw;
  const toRaw = patch.toId !== undefined ? getLocationName(toId) : current.toRaw;
  const kimsengDate = patch.kimsengDate !== undefined ? patch.kimsengDate.trim() : current.kimsengDate;
  const departureTime =
    patch.departureTime !== undefined ? patch.departureTime.trim() : current.departureTime;
  const seats = patch.seats !== undefined ? patch.seats : current.seats;

  return {
    ...current,
    ...patch,
    fromId,
    toId,
    fromRaw,
    toRaw,
    kimsengDate,
    departureTime,
    seats,
    targetUrl: buildKimsengTicketUrl(kimsengDate, fromId, toId, departureTime),
    warnings: hasFieldEdit
      ? buildWarningsForItem({
          fromId,
          fromRaw,
          toId,
          toRaw,
          kimsengDate,
          departureTime,
          seats,
        })
      : current.warnings,
    status: patch.status ?? (hasFieldEdit ? "queued" : current.status),
    statusMessage:
      hasFieldEdit && patch.statusMessage === undefined
        ? undefined
        : (patch.statusMessage ?? current.statusMessage),
    durationMs:
      hasFieldEdit && patch.durationMs === undefined
        ? undefined
        : (patch.durationMs ?? current.durationMs),
    conflictDetails:
      "conflictDetails" in patch
        ? patch.conflictDetails
        : hasFieldEdit
          ? undefined
          : current.conflictDetails,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Updates an existing booking item (either editable schedule fields or execution status).
 */
export async function updateBooking(
  id: string,
  patch: BookingPatch
): Promise<BookingQueueItem | null> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`SELECT payload FROM ks_kimseng_bookings WHERE id = ${id} LIMIT 1`;
    if (rows.length === 0) return null;

    const current = normalizeStoredItem(parseJsonColumn<Record<string, unknown>>(rows[0].payload));
    const updated = applyBookingPatch(current, patch);
    const payload = JSON.stringify(updated);
    await sql`
      UPDATE ks_kimseng_bookings
      SET status = ${updated.status},
          updated_at = ${updated.updatedAt}::timestamptz,
          payload = ${payload}::jsonb
      WHERE id = ${id}
    `;
    return updated;
  }

  return withLock(async () => {
    const items = await readStoreUnlocked();
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) return null;

    const updated = applyBookingPatch(items[index], patch);
    items[index] = updated;
    await writeStoreUnlocked(items);
    return updated;
  });
}

export async function saveBookingUpdate(
  current: BookingQueueItem,
  patch: BookingPatch
): Promise<BookingQueueItem> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const updated = applyBookingPatch(current, patch);
    const payload = JSON.stringify(updated);
    await sql`
      UPDATE ks_kimseng_bookings
      SET status = ${updated.status},
          updated_at = ${updated.updatedAt}::timestamptz,
          payload = ${payload}::jsonb
      WHERE id = ${current.id}
    `;
    return updated;
  }

  const res = await updateBooking(current.id, patch);
  return res ?? applyBookingPatch(current, patch);
}

/**
 * Deletes a single booking from the queue.
 */
export async function deleteBooking(id: string): Promise<boolean> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`DELETE FROM ks_kimseng_bookings WHERE id = ${id} RETURNING id`;
    return rows.length > 0;
  }

  return withLock(async () => {
    const items = await readStoreUnlocked();
    const next = items.filter((item) => item.id !== id);
    if (next.length === items.length) return false;
    await writeStoreUnlocked(next);
    return true;
  });
}

/**
 * Removes all completed ("booked") items from the queue.
 */
export async function clearCompletedBookings(): Promise<number> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`
      WITH deleted AS (
        DELETE FROM ks_kimseng_bookings WHERE status = 'booked' RETURNING id
      )
      SELECT COUNT(*)::int AS count FROM deleted
    `;
    return Number(rows[0]?.count ?? 0);
  }

  return withLock(async () => {
    const items = await readStoreUnlocked();
    const next = items.filter((item) => item.status !== "booked");
    const removedCount = items.length - next.length;
    if (removedCount > 0) {
      await writeStoreUnlocked(next);
    }
    return removedCount;
  });
}

/**
 * Clears all booking history items from the queue.
 */
export async function clearAllBookings(): Promise<number> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`
      WITH deleted AS (
        DELETE FROM ks_kimseng_bookings RETURNING id
      )
      SELECT COUNT(*)::int AS count FROM deleted
    `;
    return Number(rows[0]?.count ?? 0);
  }

  return withLock(async () => {
    const items = await readStoreUnlocked();
    const removedCount = items.length;
    if (removedCount > 0) {
      await writeStoreUnlocked([]);
    }
    return removedCount;
  });
}

export interface TransactionClearState {
  clearedBeforeUnix: number;
  hiddenBookingIds: string[];
}

function sanitizeTxClearState(parsed: Partial<TransactionClearState> | null): TransactionClearState {
  return {
    clearedBeforeUnix:
      typeof parsed?.clearedBeforeUnix === "number" ? parsed.clearedBeforeUnix : 0,
    hiddenBookingIds: Array.isArray(parsed?.hiddenBookingIds)
      ? parsed.hiddenBookingIds.map((id) => String(id))
      : [],
  };
}

async function readTxClearUnlocked(): Promise<TransactionClearState> {
  try {
    const raw = await fs.readFile(TX_CLEAR_PATH, "utf8");
    return sanitizeTxClearState(JSON.parse(raw) as Partial<TransactionClearState>);
  } catch {
    return { clearedBeforeUnix: 0, hiddenBookingIds: [] };
  }
}

/**
 * Reads the persistent clear-state for the Live Transactions view.
 */
export async function getTransactionClearState(): Promise<TransactionClearState> {
  if (isDatabaseConfigured()) {
    const stored = await getAppState<Partial<TransactionClearState>>(TX_CLEAR_STATE_KEY);
    return sanitizeTxClearState(stored);
  }
  return withLock(() => readTxClearUnlocked());
}

/**
 * Persists cleared Live Transaction IDs and cutoff timestamp across page reloads and restarts.
 */
export async function clearTransactionHistory(
  currentBookingIds: string[],
  latestCreatedAt = 0
): Promise<TransactionClearState> {
  if (isDatabaseConfigured()) {
    const prev = await getTransactionClearState();
    const mergedIds = Array.from(
      new Set([...prev.hiddenBookingIds, ...currentBookingIds.map((id) => String(id))])
    ).slice(-MAX_HIDDEN_TX_IDS);
    const nextState: TransactionClearState = {
      clearedBeforeUnix: Math.max(prev.clearedBeforeUnix, latestCreatedAt),
      hiddenBookingIds: mergedIds,
    };
    await setAppState(TX_CLEAR_STATE_KEY, nextState);
    return nextState;
  }

  return withLock(async () => {
    const prev = await readTxClearUnlocked();
    const mergedIds = Array.from(
      new Set([...prev.hiddenBookingIds, ...currentBookingIds.map((id) => String(id))])
    ).slice(-MAX_HIDDEN_TX_IDS);
    const nextState: TransactionClearState = {
      clearedBeforeUnix: Math.max(prev.clearedBeforeUnix, latestCreatedAt),
      hiddenBookingIds: mergedIds,
    };
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tempPath = `${TX_CLEAR_PATH}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(nextState, null, 2), "utf8");
    await fs.rename(tempPath, TX_CLEAR_PATH);
    return nextState;
  });
}

/**
 * Clears the transaction hide filter so all Kimseng Express transactions reappear.
 */
export async function restoreTransactionHistory(): Promise<void> {
  if (isDatabaseConfigured()) {
    await deleteAppState(TX_CLEAR_STATE_KEY);
    return;
  }
  return withLock(async () => {
    await fs.rm(TX_CLEAR_PATH, { force: true }).catch(() => undefined);
  });
}

/**
 * Filters live transactions against the persistent local clear-state.
 */
export function filterVisibleTransactions(
  transactions: LiveKimsengTransaction[],
  clearState: TransactionClearState
): LiveKimsengTransaction[] {
  if (clearState.hiddenBookingIds.length === 0 && clearState.clearedBeforeUnix <= 0) {
    return transactions;
  }
  const hiddenSet = new Set(clearState.hiddenBookingIds);
  return transactions.filter((tx) => {
    if (hiddenSet.has(tx.bookingId)) return false;
    if (
      clearState.clearedBeforeUnix > 0 &&
      tx.createdAt > 0 &&
      tx.createdAt < clearState.clearedBeforeUnix
    ) {
      return false;
    }
    return true;
  });
}
