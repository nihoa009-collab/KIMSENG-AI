import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  getAppState,
  isDatabaseConfigured,
  scheduleAutoPruneIfNeeded,
  setAppState,
} from "@/lib/db";
import type {
  BoardingSheetAnnotations,
  InkPoint,
  InkStroke,
  StrokeTool,
} from "@/types/boarding";

const BASE_RUNTIME_DIR =
  process.env.VERCEL === "1" ? path.join(os.tmpdir(), "ks-bot") : process.cwd();
const DATA_DIR = path.join(BASE_RUNTIME_DIR, "data");
const BOARDING_STORE_PATH = path.join(DATA_DIR, "boarding-sheets.json");

export const SHEET_KEY_REGEX = /^[a-zA-Z0-9:_-]{4,120}$/;

const MAX_CELL_KEYS = 40;
const MAX_STROKES_PER_CELL = 150;
const MAX_POINTS_PER_STROKE = 250;
const MAX_LOCAL_SHEETS = 60;

const VALID_STROKE_TOOLS = new Set<StrokeTool>([
  "pen_blue",
  "pen_black",
  "pen_red",
  "highlighter_green",
]);

let boardingStoreLock: Promise<unknown> = Promise.resolve();

function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = boardingStoreLock.then(fn, fn);
  boardingStoreLock = next.catch(() => undefined);
  return next;
}

export function isValidSheetKey(key: string | null | undefined): key is string {
  return typeof key === "string" && SHEET_KEY_REGEX.test(key);
}

function clamp01Rounded(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const clamped = Math.min(1, Math.max(0, num));
  return Math.round(clamped * 10000) / 10000;
}

function subsamplePoints(points: InkPoint[]): InkPoint[] {
  if (points.length <= MAX_POINTS_PER_STROKE) return points;
  const result: InkPoint[] = [];
  const lastIdx = points.length - 1;
  for (let i = 0; i < MAX_POINTS_PER_STROKE; i += 1) {
    const idx =
      i === MAX_POINTS_PER_STROKE - 1
        ? lastIdx
        : Math.round((i / (MAX_POINTS_PER_STROKE - 1)) * lastIdx);
    result.push(points[idx]);
  }
  return result;
}

function sanitizeStroke(raw: unknown): InkStroke | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<InkStroke>;
  if (typeof candidate.id !== "string" || !candidate.id.trim()) return null;
  if (!candidate.tool || !VALID_STROKE_TOOLS.has(candidate.tool)) return null;
  if (!Array.isArray(candidate.points) || candidate.points.length === 0) return null;

  const cleanPoints: InkPoint[] = [];
  for (const pt of candidate.points) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    cleanPoints.push([
      clamp01Rounded(pt[0]),
      clamp01Rounded(pt[1]),
      pt.length >= 3 ? clamp01Rounded(pt[2]) : 0.5,
    ]);
  }

  if (cleanPoints.length === 0) return null;
  const createdAt = Number(candidate.createdAt);

  return {
    id: candidate.id.trim().slice(0, 64),
    tool: candidate.tool,
    points: subsamplePoints(cleanPoints),
    createdAt: Number.isFinite(createdAt) && createdAt > 0 ? Math.floor(createdAt) : Date.now(),
  };
}

export function sanitizeBoardingAnnotations(
  sheetKey: string,
  raw: Partial<BoardingSheetAnnotations> | null | undefined
): BoardingSheetAnnotations {
  const strokesByCell: Record<string, InkStroke[]> = {};
  if (raw?.strokesByCell && typeof raw.strokesByCell === "object") {
    const entries = Object.entries(raw.strokesByCell).slice(0, MAX_CELL_KEYS);
    for (const [cellKey, rawStrokes] of entries) {
      if (!cellKey || typeof cellKey !== "string") continue;
      if (cellKey !== "header" && !/^seat:[A-Za-z0-9_-]{1,20}$/.test(cellKey)) continue;
      if (!Array.isArray(rawStrokes)) continue;

      const cleanStrokes: InkStroke[] = [];
      for (const s of rawStrokes.slice(-MAX_STROKES_PER_CELL)) {
        const clean = sanitizeStroke(s);
        if (clean) cleanStrokes.push(clean);
      }
      if (cleanStrokes.length > 0) {
        strokesByCell[cellKey] = cleanStrokes;
      }
    }
  }

  const checkedSeats: Record<string, boolean> = {};
  if (raw?.checkedSeats && typeof raw.checkedSeats === "object") {
    for (const [seatLabel, checked] of Object.entries(raw.checkedSeats).slice(0, MAX_CELL_KEYS)) {
      if (/^[A-Za-z0-9_-]{1,20}$/.test(seatLabel) && checked === true) {
        checkedSeats[seatLabel] = true;
      }
    }
  }

  const updatedAtRaw =
    typeof raw?.updatedAt === "string" && !Number.isNaN(Date.parse(raw.updatedAt))
      ? raw.updatedAt
      : new Date().toISOString();

  return {
    sheetKey,
    updatedAt: updatedAtRaw,
    strokesByCell,
    checkedSeats,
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
    strokesByCell: patch.strokesByCell,
    checkedSeats: patch.checkedSeats,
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
