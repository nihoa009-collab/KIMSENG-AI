import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

interface NeonGlobalState {
  url: string;
  sql: NeonQueryFunction<false, false>;
}

export const NEON_FREE_LIMIT_BYTES = 1024 * 1024 * 1024;
export const EMERGENCY_THRESHOLD_RATIO = 0.75;
export const DEFAULT_RETENTION_DAYS = 14;
export const DEFAULT_MAX_FINISHED_ROWS = 200;
export const EMERGENCY_RETENTION_DAYS = 3;
export const EMERGENCY_MAX_FINISHED_ROWS = 30;
export const MAX_HIDDEN_TX_IDS = 200;
export const AUTO_PRUNE_INTERVAL_MS = 60 * 60 * 1000;

export function getCurrentPhnomPenhDateParts(now = new Date()): {
  year: string;
  month: string;
  day: string;
  hour: number;
  minute: number;
  yearMonth: string;
  isoDate: string;
  minutesOfDay: number;
} {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return {
    year,
    month,
    day,
    hour,
    minute,
    yearMonth: `${year}-${month}`,
    isoDate: `${year}-${month}-${day}`,
    minutesOfDay: hour * 60 + minute,
  };
}

export function getCurrentPhnomPenhYearMonth(now = new Date()): string {
  return getCurrentPhnomPenhDateParts(now).yearMonth;
}

export function getCurrentPhnomPenhIsoDate(now = new Date()): string {
  return getCurrentPhnomPenhDateParts(now).isoDate;
}

export function getCurrentPhnomPenhMinutes(now = new Date()): number {
  return getCurrentPhnomPenhDateParts(now).minutesOfDay;
}

/**
 * Deletes all boarding sheet annotations, seat-grid snapshots, and trip lists
 * belonging to finished calendar months (< currentYearMonth in Asia/Phnom_Penh).
 */
export async function pruneExpiredMonthlyBoardingStates(
  currentYearMonth = getCurrentPhnomPenhYearMonth()
): Promise<number> {
  const sql = getSql();
  if (!sql) return 0;
  await ensureDbSchema();
  const rows = await sql`
    WITH deleted AS (
      DELETE FROM ks_app_state
      WHERE
        (
          (
            key LIKE 'boarding_sheet:bmb:%'
            OR key LIKE 'boarding_grid:bmb:%'
            OR key LIKE 'boarding_day_trips:bmb:%'
          )
          AND substring(key FROM 'bmb:([0-9]{4}-[0-9]{2})-[0-9]{2}:') IS NOT NULL
          AND substring(key FROM 'bmb:([0-9]{4}-[0-9]{2})-[0-9]{2}:') < ${currentYearMonth}
        )
        OR (
          key LIKE 'boarding_route_trips:bmb:%'
          AND substring(key FROM 'bmb:([0-9]{4}-[0-9]{2}):') IS NOT NULL
          AND substring(key FROM 'bmb:([0-9]{4}-[0-9]{2}):') < ${currentYearMonth}
        )
        OR (
          key LIKE 'boarding_sheet:%'
          AND key NOT LIKE 'boarding_sheet:bmb:%'
          AND updated_at < NOW() - INTERVAL '35 days'
        )
      RETURNING key
    )
    SELECT COUNT(*)::int AS count FROM deleted
  `;
  return Number((rows[0] as { count?: number } | undefined)?.count ?? 0);
}

export interface DatabaseStorageStats {
  configured: boolean;
  usedBytes: number;
  limitBytes: number;
  usagePercent: number;
  kimsengRows: number;
  bookmebusRows: number;
  lastPrunedAt: string | null;
}

export interface PruneDatabaseResult {
  ran: boolean;
  aggressive: boolean;
  deletedKimseng: number;
  deletedBookMeBus: number;
  trimmedHiddenIds: number;
  stats: DatabaseStorageStats | null;
}

const globalForDb = globalThis as typeof globalThis & {
  __ksNeonSql?: NeonGlobalState;
  __ksNeonSchemaReady?: { url: string; promise: Promise<void> };
  __ksLastPruneAt?: number;
  __ksLastPruneIso?: string;
  __ksPruneInFlight?: Promise<PruneDatabaseResult>;
};

function resolveDatabaseUrl(): string {
  return process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim() || "";
}

/**
 * Returns true when a Neon/Postgres connection string is configured.
 */
export function isDatabaseConfigured(): boolean {
  return Boolean(resolveDatabaseUrl());
}

/**
 * Lazily returns a Neon HTTP SQL client, or null when no DATABASE_URL is configured.
 * Safe at Next.js build time (never initializes at module evaluation).
 */
export function getSql(): NeonQueryFunction<false, false> | null {
  const url = resolveDatabaseUrl();
  if (!url) return null;

  if (!globalForDb.__ksNeonSql || globalForDb.__ksNeonSql.url !== url) {
    globalForDb.__ksNeonSql = {
      url,
      sql: neon(url),
    };
  }
  return globalForDb.__ksNeonSql.sql;
}

/**
 * Ensures KS BOT tables and indexes exist in Neon Postgres (idempotent, memoized per URL).
 */
export async function ensureDbSchema(): Promise<void> {
  const url = resolveDatabaseUrl();
  const sql = getSql();
  if (!url || !sql) return;

  if (globalForDb.__ksNeonSchemaReady?.url === url) {
    return globalForDb.__ksNeonSchemaReady.promise;
  }

  const schemaPromise = (async () => {
    await Promise.all([
      sql`
        CREATE TABLE IF NOT EXISTS ks_kimseng_bookings (
          id TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL,
          payload JSONB NOT NULL
        )
      `,
      sql`
        CREATE TABLE IF NOT EXISTS ks_bookmebus_bookings (
          id TEXT PRIMARY KEY,
          status TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL,
          payload JSONB NOT NULL
        )
      `,
      sql`
        CREATE TABLE IF NOT EXISTS ks_app_state (
          key TEXT PRIMARY KEY,
          value JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `,
    ]);
    await Promise.all([
      sql`
        CREATE INDEX IF NOT EXISTS idx_ks_kimseng_bookings_created_at
        ON ks_kimseng_bookings (created_at DESC)
      `,
      sql`
        CREATE INDEX IF NOT EXISTS idx_ks_bookmebus_bookings_created_at
        ON ks_bookmebus_bookings (created_at DESC)
      `,
    ]);
  })().catch((error) => {
    if (globalForDb.__ksNeonSchemaReady?.url === url) {
      globalForDb.__ksNeonSchemaReady = undefined;
    }
    throw error;
  });

  globalForDb.__ksNeonSchemaReady = { url, promise: schemaPromise };
  return schemaPromise;
}

export function parseJsonColumn<T>(raw: unknown): T {
  if (typeof raw === "string") {
    return JSON.parse(raw) as T;
  }
  return raw as T;
}

/**
 * Reads a JSON value from ks_app_state by key.
 */
export async function getAppState<T>(key: string): Promise<T | null> {
  const sql = getSql();
  if (!sql) return null;
  await ensureDbSchema();
  const rows = await sql`SELECT value FROM ks_app_state WHERE key = ${key} LIMIT 1`;
  if (rows.length === 0) return null;
  return parseJsonColumn<T>(rows[0].value);
}

/**
 * Upserts a JSON value into ks_app_state by key.
 */
export async function setAppState<T>(key: string, value: T): Promise<void> {
  const sql = getSql();
  if (!sql) return;
  await ensureDbSchema();
  const serialized = JSON.stringify(value);
  await sql`
    INSERT INTO ks_app_state (key, value, updated_at)
    VALUES (${key}, ${serialized}::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET
      value = EXCLUDED.value,
      updated_at = NOW()
  `;
}

/**
 * Deletes a key from ks_app_state.
 */
export async function deleteAppState(key: string): Promise<void> {
  const sql = getSql();
  if (!sql) return;
  await ensureDbSchema();
  await sql`DELETE FROM ks_app_state WHERE key = ${key}`;
}

/**
 * Reads current Neon Postgres database size and queue row counts.
 */
export async function getDatabaseStorageStats(): Promise<DatabaseStorageStats> {
  if (!isDatabaseConfigured()) {
    return {
      configured: false,
      usedBytes: 0,
      limitBytes: NEON_FREE_LIMIT_BYTES,
      usagePercent: 0,
      kimsengRows: 0,
      bookmebusRows: 0,
      lastPrunedAt: null,
    };
  }

  const sql = getSql()!;
  await ensureDbSchema();

  const rows = await sql`
    SELECT
      pg_database_size(current_database())::bigint AS db_bytes,
      (SELECT COUNT(*)::int FROM ks_kimseng_bookings) AS kimseng_rows,
      (SELECT COUNT(*)::int FROM ks_bookmebus_bookings) AS bookmebus_rows
  `;

  const row = rows[0] as
    | { db_bytes?: string | number; kimseng_rows?: number; bookmebus_rows?: number }
    | undefined;
  const usedBytes = Number(row?.db_bytes ?? 0);
  const usagePercent = Number(((usedBytes / NEON_FREE_LIMIT_BYTES) * 100).toFixed(2));

  return {
    configured: true,
    usedBytes: Number.isFinite(usedBytes) ? usedBytes : 0,
    limitBytes: NEON_FREE_LIMIT_BYTES,
    usagePercent: Number.isFinite(usagePercent) ? usagePercent : 0,
    kimsengRows: Number(row?.kimseng_rows ?? 0),
    bookmebusRows: Number(row?.bookmebus_rows ?? 0),
    lastPrunedAt: globalForDb.__ksLastPruneIso ?? null,
  };
}

async function trimHiddenArrayInState(
  stateKey: string,
  arrayField: "hiddenBookingIds" | "hiddenReservationNos"
): Promise<number> {
  const state = await getAppState<Record<string, unknown>>(stateKey);
  if (!state) return 0;

  const list = state[arrayField];
  if (!Array.isArray(list) || list.length <= MAX_HIDDEN_TX_IDS) {
    return 0;
  }

  const trimmedCount = list.length - MAX_HIDDEN_TX_IDS;
  await setAppState(stateKey, {
    ...state,
    [arrayField]: list.slice(-MAX_HIDDEN_TX_IDS),
  });
  return trimmedCount;
}

/**
 * Prunes finished booking history rows beyond retention/count caps (and aggressively if near 75% storage).
 * Active rows with status 'queued' or 'processing' are never deleted.
 */
export async function pruneDatabaseHistory(
  options: { force?: boolean; aggressive?: boolean } = {}
): Promise<PruneDatabaseResult> {
  if (!isDatabaseConfigured()) {
    return {
      ran: false,
      aggressive: false,
      deletedKimseng: 0,
      deletedBookMeBus: 0,
      trimmedHiddenIds: 0,
      stats: null,
    };
  }

  const now = Date.now();
  if (
    !options.force &&
    globalForDb.__ksLastPruneAt &&
    now - globalForDb.__ksLastPruneAt < AUTO_PRUNE_INTERVAL_MS
  ) {
    return {
      ran: false,
      aggressive: false,
      deletedKimseng: 0,
      deletedBookMeBus: 0,
      trimmedHiddenIds: 0,
      stats: null,
    };
  }

  if (globalForDb.__ksPruneInFlight) {
    return globalForDb.__ksPruneInFlight;
  }

  const run = (async (): Promise<PruneDatabaseResult> => {
    const sql = getSql()!;
    await ensureDbSchema();

    const sizeRows = await sql`SELECT pg_database_size(current_database())::bigint AS db_bytes`;
    const usedBytes = Number((sizeRows[0] as { db_bytes?: string | number } | undefined)?.db_bytes ?? 0);
    const isEmergency =
      Boolean(options.aggressive) ||
      usedBytes >= NEON_FREE_LIMIT_BYTES * EMERGENCY_THRESHOLD_RATIO;

    const retentionDays = isEmergency ? EMERGENCY_RETENTION_DAYS : DEFAULT_RETENTION_DAYS;
    const maxFinished = isEmergency ? EMERGENCY_MAX_FINISHED_ROWS : DEFAULT_MAX_FINISHED_ROWS;

    const [ksDeletedRows, bmbDeletedRows, trimmedKs, trimmedBmb] = await Promise.all([
      sql`
        WITH ranked_finished AS (
          SELECT
            id,
            created_at,
            ROW_NUMBER() OVER (ORDER BY created_at DESC) AS rn
          FROM ks_kimseng_bookings
          WHERE status NOT IN ('queued', 'processing')
        ),
        deleted AS (
          DELETE FROM ks_kimseng_bookings AS t
          USING ranked_finished AS rf
          WHERE t.id = rf.id
            AND (
              rf.rn > ${maxFinished}
              OR rf.created_at < NOW() - make_interval(days => ${retentionDays})
            )
          RETURNING t.id
        )
        SELECT COUNT(*)::int AS count FROM deleted
      `,
      sql`
        WITH ranked_finished AS (
          SELECT
            id,
            created_at,
            ROW_NUMBER() OVER (ORDER BY created_at DESC) AS rn
          FROM ks_bookmebus_bookings
          WHERE status NOT IN ('queued', 'processing')
        ),
        deleted AS (
          DELETE FROM ks_bookmebus_bookings AS t
          USING ranked_finished AS rf
          WHERE t.id = rf.id
            AND (
              rf.rn > ${maxFinished}
              OR rf.created_at < NOW() - make_interval(days => ${retentionDays})
            )
          RETURNING t.id
        )
        SELECT COUNT(*)::int AS count FROM deleted
      `,
      trimHiddenArrayInState("kimseng_tx_clear", "hiddenBookingIds"),
      trimHiddenArrayInState("bookmebus_tx_clear", "hiddenReservationNos"),
      pruneExpiredMonthlyBoardingStates(),
    ]);

    globalForDb.__ksLastPruneAt = Date.now();
    globalForDb.__ksLastPruneIso = new Date().toISOString();
    const stats = await getDatabaseStorageStats();

    return {
      ran: true,
      aggressive: isEmergency,
      deletedKimseng: Number((ksDeletedRows[0] as { count?: number } | undefined)?.count ?? 0),
      deletedBookMeBus: Number((bmbDeletedRows[0] as { count?: number } | undefined)?.count ?? 0),
      trimmedHiddenIds: trimmedKs + trimmedBmb,
      stats,
    };
  })().finally(() => {
    globalForDb.__ksPruneInFlight = undefined;
  });

  globalForDb.__ksPruneInFlight = run;
  return run;
}

/**
 * Triggers non-blocking background pruning at most once per hour when Neon Postgres is active.
 */
export function scheduleAutoPruneIfNeeded(): void {
  if (!isDatabaseConfigured()) return;
  if (
    globalForDb.__ksLastPruneAt &&
    Date.now() - globalForDb.__ksLastPruneAt < AUTO_PRUNE_INTERVAL_MS
  ) {
    return;
  }
  void pruneDatabaseHistory().catch(() => undefined);
}
