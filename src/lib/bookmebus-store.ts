import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import {
  getBookMeBusAgencyName,
  getBookMeBusLocationName,
} from "@/constants/bookmebus";
import { buildBookMeBusSellTicketsUrl, classifyPhone } from "@/lib/bookmebus-parser";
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

export async function listBookMeBusBookings(): Promise<BookMeBusQueueItem[]> {
  return withLock(() => readStoreUnlocked());
}

export async function getBookMeBusBookingById(id: string): Promise<BookMeBusQueueItem | null> {
  return withLock(async () => {
    const items = await readStoreUnlocked();
    return items.find((item) => item.id === id) ?? null;
  });
}

export async function addBookMeBusBookings(
  parsedList: ParsedBookMeBusBooking[]
): Promise<BookMeBusQueueItem[]> {
  return withLock(async () => {
    const existing = await readStoreUnlocked();
    const now = new Date().toISOString();

    const added: BookMeBusQueueItem[] = parsedList.map((parsed) => ({
      ...parsed,
      id: crypto.randomUUID(),
      status: "queued",
      createdAt: now,
      updatedAt: now,
      targetUrl: buildBookMeBusSellTicketsUrl(
        parsed.bookmebusDate,
        parsed.fromId,
        parsed.toId
      ),
    }));

    await writeStoreUnlocked([...added, ...existing]);
    return added;
  });
}

export type BookMeBusPatch = Partial<
  Pick<
    BookMeBusQueueItem,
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

export async function updateBookMeBusBooking(
  id: string,
  patch: BookMeBusPatch
): Promise<BookMeBusQueueItem | null> {
  return withLock(async () => {
    const items = await readStoreUnlocked();
    const index = items.findIndex((item) => item.id === id);
    if (index === -1) return null;

    const current = items[index];
    const hasFieldEdit =
      patch.fromId !== undefined ||
      patch.toId !== undefined ||
      patch.bookmebusDate !== undefined ||
      patch.departureTime !== undefined ||
      patch.seats !== undefined ||
      patch.agencyId !== undefined ||
      patch.description !== undefined ||
      patch.phoneRaw !== undefined;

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

    const updated: BookMeBusQueueItem = {
      ...current,
      ...patch,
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
      normalizedPhone: phoneInfo.originalFormatted,
      isForeignPhone: phoneRaw ? phoneInfo.isForeign : false,
      targetUrl: buildBookMeBusSellTicketsUrl(bookmebusDate, fromId, toId),
      warnings: hasFieldEdit
        ? buildBookMeBusWarnings({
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

    items[index] = updated;
    await writeStoreUnlocked(items);
    return updated;
  });
}

export async function deleteBookMeBusBooking(id: string): Promise<boolean> {
  return withLock(async () => {
    const items = await readStoreUnlocked();
    const next = items.filter((item) => item.id !== id);
    if (next.length === items.length) return false;
    await writeStoreUnlocked(next);
    return true;
  });
}

export async function clearCompletedBookMeBusBookings(): Promise<number> {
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

async function readTxClearUnlocked(): Promise<BookMeBusTxClearState> {
  try {
    const raw = await fs.readFile(BMB_TX_CLEAR_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<BookMeBusTxClearState>;
    return {
      hiddenReservationNos: Array.isArray(parsed.hiddenReservationNos)
        ? parsed.hiddenReservationNos.map((n) => String(n))
        : [],
    };
  } catch {
    return { hiddenReservationNos: [] };
  }
}

export async function getBookMeBusTxClearState(): Promise<BookMeBusTxClearState> {
  return withLock(() => readTxClearUnlocked());
}

export async function clearBookMeBusTxHistory(
  reservationNos: string[]
): Promise<BookMeBusTxClearState> {
  return withLock(async () => {
    const prev = await readTxClearUnlocked();
    const nextState: BookMeBusTxClearState = {
      hiddenReservationNos: Array.from(
        new Set([...prev.hiddenReservationNos, ...reservationNos.map((n) => String(n))])
      ),
    };
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tempPath = `${BMB_TX_CLEAR_PATH}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(nextState, null, 2), "utf8");
    await fs.rename(tempPath, BMB_TX_CLEAR_PATH);
    return nextState;
  });
}

export async function restoreBookMeBusTxHistory(): Promise<void> {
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
