import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getAppState,
  isDatabaseConfigured,
  scheduleAutoPruneIfNeeded,
  setAppState,
} from "@/lib/db";
import type { BoardingSheetAnnotations, SeatCheckInStatus } from "@/types/boarding";

const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const DATA_DIR = path.join(BASE_RUNTIME_DIR, "data");
const BOARDING_STORE_PATH = path.join(DATA_DIR, "boarding-sheets.json");

export const SHEET_KEY_REGEX = /^[a-zA-Z0-9:_-]{4,120}$/;

const MAX_CELL_KEYS = 40;
const MAX_LOCAL_SHEETS = 60;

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
        (status === "present" || status === "en_route" || status === "no_show")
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

  return {
    sheetKey,
    updatedAt: updatedAtRaw,
    checkedSeats,
    seatStatuses,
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

export async function getBoardingSheetAnnotations(
  sheetKey: string
): Promise<BoardingSheetAnnotations> {
  if (!isValidSheetKey(sheetKey)) {
    return sanitizeBoardingAnnotations("", null);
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

  const next = sanitizeBoardingAnnotations(sheetKey, {
    checkedSeats: patch.checkedSeats,
    seatStatuses: patch.seatStatuses,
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
