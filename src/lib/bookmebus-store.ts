import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import {
  BOOKMEBUS_BASE_URL,
  getBookMeBusAgencyName,
  getBookMeBusLocationName,
} from "@/constants/bookmebus";
import { buildBookMeBusSellTicketsUrl, classifyPhone } from "@/lib/bookmebus-parser";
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
import type {
  BookMeBusQueueItem,
  LiveBookMeBusTransaction,
  ParsedBookMeBusBooking,
} from "@/types/bookmebus";

const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const DATA_DIR = path.join(BASE_RUNTIME_DIR, "data");
const BMB_STORE_PATH = path.join(DATA_DIR, "bookmebus-bookings.json");
const BMB_TX_CLEAR_PATH = path.join(DATA_DIR, "bookmebus-transactions-cleared.json");

let bmbLock: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = bmbLock.then(fn, fn);
  bmbLock = next.catch(() => undefined);
  return next;
}

function buildBookMeBusWarnings(
  item: Pick<
    BookMeBusQueueItem,
    | "taskType"
    | "ticketId"
    | "phoneRaw"
    | "fromId"
    | "fromRaw"
    | "toId"
    | "toRaw"
    | "bookmebusDate"
    | "departureTime"
    | "seats"
    | "agencyId"
    | "byRaw"
  >
): string[] {
  if (item.taskType === "edit_phone") {
    const warnings: string[] = [];
    if (!item.ticketId.trim()) {
      warnings.push("Missing PNR reservation number");
    }
    if (!item.phoneRaw.trim()) {
      warnings.push("Missing client Phone number");
    }
    return warnings;
  }

  const warnings: string[] = [];
  if (item.fromId === null) {
    warnings.push(item.fromRaw ? `Unrecognized origin: "${item.fromRaw}"` : "Missing origin city");
  }
  if (item.toId === null) {
    warnings.push(item.toRaw ? `Unrecognized destination: "${item.toRaw}"` : "Missing destination city");
  }
  if (!item.bookmebusDate || !/^\d{2}\/\d{2}\/\d{4}$/.test(item.bookmebusDate)) {
    warnings.push("Missing or invalid date (expected DD/MM/YYYY)");
  }
  if (!item.departureTime) {
    warnings.push("Missing or invalid departure time");
  }
  if (item.seats.length === 0) {
    warnings.push("No seat numbers found");
  }
  if (item.agencyId === null) {
    warnings.push(
      item.byRaw
        ? `Could not map "By: ${item.byRaw}" to a BookMeBus Agency`
        : "Missing BookMeBus Agency"
    );
  }
  return warnings;
}

async function readStoreUnlocked(): Promise<BookMeBusQueueItem[]> {
  try {
    const raw = await fs.readFile(BMB_STORE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BookMeBusQueueItem[]) : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

async function writeStoreUnlocked(items: BookMeBusQueueItem[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempPath = `${BMB_STORE_PATH}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(items, null, 2), "utf8");
  await fs.rename(tempPath, BMB_STORE_PATH);
}

const BMB_TX_CLEAR_STATE_KEY = "bookmebus_tx_clear";

export async function listBookMeBusBookings(limit = 100): Promise<BookMeBusQueueItem[]> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`
      SELECT payload
      FROM ks_bookmebus_bookings
      ORDER BY created_at DESC
      LIMIT ${limit}
    `;
    return rows.map((row) => parseJsonColumn<BookMeBusQueueItem>(row.payload));
  }
  return withLock(() => readStoreUnlocked());
}

export async function getBookMeBusBookingById(id: string): Promise<BookMeBusQueueItem | null> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`SELECT payload FROM ks_bookmebus_bookings WHERE id = ${id} LIMIT 1`;
    if (rows.length === 0) return null;
    return parseJsonColumn<BookMeBusQueueItem>(rows[0].payload);
  }
  return withLock(async () => {
    const items = await readStoreUnlocked();
    return items.find((item) => item.id === id) ?? null;
  });
}

function buildBookMeBusTargetUrl(parsed: {
  taskType?: BookMeBusQueueItem["taskType"];
  ticketId: string;
  bookmebusDate: string;
  fromId: number | null;
  toId: number | null;
}): string {
  if (parsed.taskType === "edit_phone") {
    const pnrDigits = parsed.ticketId.replace(/^R-/i, "").trim();
    if (pnrDigits) {
      return `${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd&query_param=${encodeURIComponent(
        pnrDigits
      )}`;
    }
    return `${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd`;
  }
  return buildBookMeBusSellTicketsUrl(parsed.bookmebusDate, parsed.fromId, parsed.toId);
}

export async function addBookMeBusBookings(
  parsedList: ParsedBookMeBusBooking[]
): Promise<BookMeBusQueueItem[]> {
  const now = new Date().toISOString();
  const added: BookMeBusQueueItem[] = parsedList.map((parsed) => {
    const pnrDigits = parsed.ticketId.replace(/^R-/i, "").trim();
    return {
      ...parsed,
      id: crypto.randomUUID(),
      status: "queued",
      createdAt: now,
      updatedAt: now,
      reservationNumber:
        parsed.taskType === "edit_phone" && pnrDigits ? `R-${pnrDigits}` : undefined,
      targetUrl: buildBookMeBusTargetUrl(parsed),
    };
  });

  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    await Promise.all(
      added.map((item) => {
        const payload = JSON.stringify(item);
        return sql`
          INSERT INTO ks_bookmebus_bookings (id, status, created_at, updated_at, payload)
          VALUES (${item.id}, ${item.status}, ${item.createdAt}::timestamptz, ${item.updatedAt}::timestamptz, ${payload}::jsonb)
        `;
      })
    );
    scheduleAutoPruneIfNeeded();
    return added;
  }

  return withLock(async () => {
    const existing = await readStoreUnlocked();
    await writeStoreUnlocked([...added, ...existing]);
    return added;
  });
}

export type BookMeBusPatch = Partial<
  Pick<
    BookMeBusQueueItem,
    | "ticketId"
    | "fromId"
    | "toId"
    | "bookmebusDate"
    | "departureTime"
    | "seats"
    | "agencyId"
    | "description"
    | "phoneRaw"
    | "status"
    | "statusMessage"
    | "matchedScheduleText"
    | "reservationNumber"
    | "reservationUrl"
    | "durationMs"
  >
>;

function applyBookMeBusPatch(
  current: BookMeBusQueueItem,
  patch: BookMeBusPatch
): BookMeBusQueueItem {
  const hasFieldEdit =
    patch.ticketId !== undefined ||
    patch.fromId !== undefined ||
    patch.toId !== undefined ||
    patch.bookmebusDate !== undefined ||
    patch.departureTime !== undefined ||
    patch.seats !== undefined ||
    patch.agencyId !== undefined ||
    patch.description !== undefined ||
    patch.phoneRaw !== undefined;

  const isPhoneEdit = current.taskType === "edit_phone";
  const ticketId =
    patch.ticketId !== undefined
      ? patch.ticketId.replace(/^R-/i, "").trim()
      : current.ticketId;
  const fromId = patch.fromId !== undefined ? patch.fromId : current.fromId;
  const toId = patch.toId !== undefined ? patch.toId : current.toId;
  const fromRaw = patch.fromId !== undefined ? getBookMeBusLocationName(fromId) : current.fromRaw;
  const toRaw = patch.toId !== undefined ? getBookMeBusLocationName(toId) : current.toRaw;
  const bookmebusDate =
    patch.bookmebusDate !== undefined ? patch.bookmebusDate.trim() : current.bookmebusDate;
  const dmy = bookmebusDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const isoDate = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : current.isoDate;
  const departureTime =
    patch.departureTime !== undefined ? patch.departureTime.trim() : current.departureTime;
  const seats = patch.seats !== undefined ? patch.seats : current.seats;
  const agencyId = patch.agencyId !== undefined ? patch.agencyId : current.agencyId;
  const agencyName =
    patch.agencyId !== undefined ? getBookMeBusAgencyName(agencyId) : current.agencyName;
  const description =
    patch.description !== undefined ? patch.description.trim() : current.description;
  const phoneRaw = patch.phoneRaw !== undefined ? patch.phoneRaw.trim() : current.phoneRaw;
  const phoneInfo = classifyPhone(phoneRaw);
  const directEditPhone = phoneRaw.replace(/[^\d+]/g, "");

  return {
    ...current,
    ...patch,
    ticketId,
    fromId,
    toId,
    fromRaw,
    toRaw,
    bookmebusDate,
    isoDate,
    departureTime,
    seats,
    agencyId,
    agencyName,
    description,
    phoneRaw,
    normalizedPhone: isPhoneEdit ? directEditPhone : phoneInfo.originalFormatted,
    isForeignPhone: isPhoneEdit ? false : phoneRaw ? phoneInfo.isForeign : false,
    reservationNumber:
      patch.reservationNumber ??
      (isPhoneEdit && ticketId ? `R-${ticketId}` : current.reservationNumber),
    targetUrl: buildBookMeBusTargetUrl({
      taskType: current.taskType,
      ticketId,
      bookmebusDate,
      fromId,
      toId,
    }),
    warnings: hasFieldEdit
      ? buildBookMeBusWarnings({
          taskType: current.taskType,
          ticketId,
          phoneRaw: isPhoneEdit ? directEditPhone : phoneRaw,
          fromId,
          fromRaw,
          toId,
          toRaw,
          bookmebusDate,
          departureTime,
          seats,
          agencyId,
          byRaw: current.byRaw,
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
    updatedAt: new Date().toISOString(),
  };
}

export async function updateBookMeBusBooking(
  id: string,
  patch: BookMeBusPatch
): Promise<BookMeBusQueueItem | null> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`SELECT payload FROM ks_bookmebus_bookings WHERE id = ${id} LIMIT 1`;
    if (rows.length === 0) return null;

    const current = parseJsonColumn<BookMeBusQueueItem>(rows[0].payload);
    const updated = applyBookMeBusPatch(current, patch);
    const payload = JSON.stringify(updated);
    await sql`
      UPDATE ks_bookmebus_bookings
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

    const updated = applyBookMeBusPatch(items[index], patch);
    items[index] = updated;
    await writeStoreUnlocked(items);
    return updated;
  });
}

export async function saveBookMeBusBookingUpdate(
  current: BookMeBusQueueItem,
  patch: BookMeBusPatch
): Promise<BookMeBusQueueItem> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const updated = applyBookMeBusPatch(current, patch);
    const payload = JSON.stringify(updated);
    await sql`
      UPDATE ks_bookmebus_bookings
      SET status = ${updated.status},
          updated_at = ${updated.updatedAt}::timestamptz,
          payload = ${payload}::jsonb
      WHERE id = ${current.id}
    `;
    return updated;
  }

  const res = await updateBookMeBusBooking(current.id, patch);
  return res ?? applyBookMeBusPatch(current, patch);
}

export async function deleteBookMeBusBooking(id: string): Promise<boolean> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`DELETE FROM ks_bookmebus_bookings WHERE id = ${id} RETURNING id`;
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

export async function clearCompletedBookMeBusBookings(): Promise<number> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`
      WITH deleted AS (
        DELETE FROM ks_bookmebus_bookings WHERE status = 'booked' RETURNING id
      )
      SELECT COUNT(*)::int AS count FROM deleted
    `;
    return Number(rows[0]?.count ?? 0);
  }

  return withLock(async () => {
    const items = await readStoreUnlocked();
    const next = items.filter((item) => item.status !== "booked");
    const removed = items.length - next.length;
    if (removed > 0) {
      await writeStoreUnlocked(next);
    }
    return removed;
  });
}

export async function clearAllBookMeBusBookings(): Promise<number> {
  if (isDatabaseConfigured()) {
    const sql = getSql()!;
    await ensureDbSchema();
    const rows = await sql`
      WITH deleted AS (
        DELETE FROM ks_bookmebus_bookings RETURNING id
      )
      SELECT COUNT(*)::int AS count FROM deleted
    `;
    return Number(rows[0]?.count ?? 0);
  }

  return withLock(async () => {
    const items = await readStoreUnlocked();
    const removed = items.length;
    if (removed > 0) {
      await writeStoreUnlocked([]);
    }
    return removed;
  });
}

export interface BookMeBusTxClearState {
  hiddenReservationNos: string[];
}

function sanitizeBmbTxClearState(
  parsed: Partial<BookMeBusTxClearState> | null
): BookMeBusTxClearState {
  return {
    hiddenReservationNos: Array.isArray(parsed?.hiddenReservationNos)
      ? parsed.hiddenReservationNos.map((n) => String(n))
      : [],
  };
}

async function readTxClearUnlocked(): Promise<BookMeBusTxClearState> {
  try {
    const raw = await fs.readFile(BMB_TX_CLEAR_PATH, "utf8");
    return sanitizeBmbTxClearState(JSON.parse(raw) as Partial<BookMeBusTxClearState>);
  } catch {
    return { hiddenReservationNos: [] };
  }
}

export async function getBookMeBusTxClearState(): Promise<BookMeBusTxClearState> {
  if (isDatabaseConfigured()) {
    const stored = await getAppState<Partial<BookMeBusTxClearState>>(BMB_TX_CLEAR_STATE_KEY);
    return sanitizeBmbTxClearState(stored);
  }
  return withLock(() => readTxClearUnlocked());
}

export async function clearBookMeBusTxHistory(
  reservationNos: string[]
): Promise<BookMeBusTxClearState> {
  if (isDatabaseConfigured()) {
    const prev = await getBookMeBusTxClearState();
    const nextState: BookMeBusTxClearState = {
      hiddenReservationNos: Array.from(
        new Set([...prev.hiddenReservationNos, ...reservationNos.map((n) => String(n))])
      ).slice(-MAX_HIDDEN_TX_IDS),
    };
    await setAppState(BMB_TX_CLEAR_STATE_KEY, nextState);
    return nextState;
  }

  return withLock(async () => {
    const prev = await readTxClearUnlocked();
    const nextState: BookMeBusTxClearState = {
      hiddenReservationNos: Array.from(
        new Set([...prev.hiddenReservationNos, ...reservationNos.map((n) => String(n))])
      ).slice(-MAX_HIDDEN_TX_IDS),
    };
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tempPath = `${BMB_TX_CLEAR_PATH}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(nextState, null, 2), "utf8");
    await fs.rename(tempPath, BMB_TX_CLEAR_PATH);
    return nextState;
  });
}

export async function restoreBookMeBusTxHistory(): Promise<void> {
  if (isDatabaseConfigured()) {
    await deleteAppState(BMB_TX_CLEAR_STATE_KEY);
    return;
  }
  return withLock(async () => {
    await fs.rm(BMB_TX_CLEAR_PATH, { force: true }).catch(() => undefined);
  });
}

export function filterVisibleBookMeBusTransactions(
  transactions: LiveBookMeBusTransaction[],
  clearState: BookMeBusTxClearState
): LiveBookMeBusTransaction[] {
  if (clearState.hiddenReservationNos.length === 0) return transactions;
  const hidden = new Set(clearState.hiddenReservationNos);
  return transactions.filter((tx) => !hidden.has(tx.reservationNo));
}
