import { ensureDbSchema, getSql, isDatabaseConfigured } from "@/lib/db";
import type {
  AgencyChannel,
  AgencyChargeDecision,
  AgencyCodeKind,
  AgencyPayment,
  AgencyRegion,
  AgencyReportRow,
  AgencySummaryItem,
} from "@/lib/agency-report/shared";
import {
  analyzeVouchers,
  effectiveAmount,
  isCountedRow,
  isPaidRow,
  isPendingDecision,
  roundMoney,
} from "@/lib/agency-report/shared";

/**
 * Agency Report storage. These tables are separate from the boarding tables and from
 * ks_app_state, so month-end boarding cleanup never touches report or payment data.
 */

let schemaPromise: Promise<void> | null = null;

export function isAgencyStoreAvailable(): boolean {
  return isDatabaseConfigured();
}

export async function ensureAgencySchema(): Promise<void> {
  const sql = getSql();
  if (!sql) throw new Error("Database is not configured (DATABASE_URL missing).");
  if (schemaPromise) return schemaPromise;
  schemaPromise = (async () => {
    await ensureDbSchema();
    await sql`
      CREATE TABLE IF NOT EXISTS ks_agency_seats (
        id TEXT PRIMARY KEY,
        iso_date TEXT NOT NULL,
        depart_time TEXT NOT NULL DEFAULT '',
        depart_min INT NOT NULL DEFAULT 0,
        from_id INT NOT NULL DEFAULT 0,
        to_id INT NOT NULL DEFAULT 0,
        trip_id INT NOT NULL DEFAULT 0,
        route TEXT NOT NULL DEFAULT '',
        seat TEXT NOT NULL,
        res_no TEXT NOT NULL,
        channel TEXT NOT NULL,
        agency_key TEXT NOT NULL,
        agency_name TEXT NOT NULL,
        region TEXT NOT NULL,
        code_kind TEXT NOT NULL,
        ticket_type TEXT NOT NULL DEFAULT '',
        issuer TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'paid',
        description TEXT NOT NULL DEFAULT '',
        voucher TEXT NOT NULL DEFAULT '',
        voucher_issue TEXT NOT NULL DEFAULT '',
        res_amount NUMERIC,
        res_seats INT NOT NULL DEFAULT 1,
        amount NUMERIC,
        amount_source TEXT NOT NULL DEFAULT 'none',
        amount_override NUMERIC,
        no_show BOOLEAN NOT NULL DEFAULT FALSE,
        charge TEXT,
        note TEXT NOT NULL DEFAULT '',
        paid_id INT,
        passenger TEXT NOT NULL DEFAULT '',
        synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS idx_ks_agency_seats_date ON ks_agency_seats (iso_date)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_ks_agency_seats_agency ON ks_agency_seats (agency_key, iso_date)`;
    await sql`CREATE INDEX IF NOT EXISTS idx_ks_agency_seats_res ON ks_agency_seats (res_no)`;
    await sql`
      CREATE TABLE IF NOT EXISTS ks_agency_payments (
        id SERIAL PRIMARY KEY,
        agency_key TEXT NOT NULL,
        paid_on TEXT NOT NULL,
        pcs INT NOT NULL,
        amount NUMERIC NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;
  })().catch((error) => {
    schemaPromise = null;
    throw error;
  });
  return schemaPromise;
}

export interface SeatUpsert {
  id: string;
  iso_date: string;
  depart_time: string;
  depart_min: number;
  from_id: number;
  to_id: number;
  trip_id: number;
  route: string;
  seat: string;
  res_no: string;
  channel: AgencyChannel;
  agency_key: string;
  agency_name: string;
  region: AgencyRegion;
  code_kind: AgencyCodeKind;
  ticket_type: string;
  issuer: string;
  status: string;
  description: string;
  voucher: string;
  voucher_issue: string;
  res_amount: number | null;
  res_seats: number;
  amount: number | null;
  amount_source: string;
  no_show: boolean;
  passenger: string;
}

/** Inserts or refreshes seats. Decisions (charge/note/override) and payment links are preserved. */
export async function upsertSeats(rows: SeatUpsert[]): Promise<void> {
  if (rows.length === 0) return;
  const sql = getSql();
  if (!sql) throw new Error("Database is not configured.");
  await ensureAgencySchema();
  const chunkSize = 250;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const payload = JSON.stringify(rows.slice(i, i + chunkSize));
    await sql`
      INSERT INTO ks_agency_seats (
        id, iso_date, depart_time, depart_min, from_id, to_id, trip_id, route, seat, res_no,
        channel, agency_key, agency_name, region, code_kind, ticket_type, issuer, status,
        description, voucher, voucher_issue, res_amount, res_seats, amount, amount_source,
        no_show, passenger, synced_at
      )
      SELECT
        x.id, x.iso_date, x.depart_time, x.depart_min, x.from_id, x.to_id, x.trip_id, x.route, x.seat, x.res_no,
        x.channel, x.agency_key, x.agency_name, x.region, x.code_kind, x.ticket_type, x.issuer, x.status,
        x.description, x.voucher, x.voucher_issue, x.res_amount, x.res_seats, x.amount, x.amount_source,
        x.no_show, x.passenger, NOW()
      FROM jsonb_to_recordset(${payload}::jsonb) AS x(
        id text, iso_date text, depart_time text, depart_min int, from_id int, to_id int, trip_id int,
        route text, seat text, res_no text, channel text, agency_key text, agency_name text, region text,
        code_kind text, ticket_type text, issuer text, status text, description text, voucher text,
        voucher_issue text, res_amount numeric, res_seats int, amount numeric, amount_source text,
        no_show boolean, passenger text
      )
      ON CONFLICT (id) DO UPDATE SET
        iso_date = EXCLUDED.iso_date,
        depart_time = EXCLUDED.depart_time,
        depart_min = EXCLUDED.depart_min,
        from_id = EXCLUDED.from_id,
        to_id = EXCLUDED.to_id,
        trip_id = EXCLUDED.trip_id,
        route = EXCLUDED.route,
        channel = EXCLUDED.channel,
        agency_key = EXCLUDED.agency_key,
        agency_name = EXCLUDED.agency_name,
        region = EXCLUDED.region,
        code_kind = EXCLUDED.code_kind,
        ticket_type = EXCLUDED.ticket_type,
        issuer = EXCLUDED.issuer,
        status = EXCLUDED.status,
        description = EXCLUDED.description,
        voucher = EXCLUDED.voucher,
        voucher_issue = EXCLUDED.voucher_issue,
        res_amount = EXCLUDED.res_amount,
        res_seats = EXCLUDED.res_seats,
        amount = EXCLUDED.amount,
        amount_source = EXCLUDED.amount_source,
        no_show = ks_agency_seats.no_show OR EXCLUDED.no_show,
        passenger = EXCLUDED.passenger,
        synced_at = NOW()
    `;
  }
}

/** Reservation amounts already read from the reservation detail page (avoids refetching). */
export async function getKnownDetailAmounts(
  resNos: string[]
): Promise<Map<string, { resAmount: number; resSeats: number }>> {
  const map = new Map<string, { resAmount: number; resSeats: number }>();
  if (resNos.length === 0) return map;
  const sql = getSql();
  if (!sql) return map;
  await ensureAgencySchema();
  const rows = await sql`
    SELECT DISTINCT res_no, res_amount, res_seats
    FROM ks_agency_seats
    WHERE res_no = ANY(${resNos}) AND amount_source = 'detail' AND res_amount IS NOT NULL
  `;
  for (const r of rows as Array<{ res_no: string; res_amount: string; res_seats: number }>) {
    map.set(r.res_no, { resAmount: Number(r.res_amount), resSeats: Number(r.res_seats) });
  }
  return map;
}

function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: `${month}-31` };
}

interface DbRow {
  id: string;
  iso_date: string;
  depart_time: string;
  depart_min: number;
  route: string;
  seat: string;
  res_no: string;
  channel: string;
  agency_key: string;
  agency_name: string;
  region: string;
  code_kind: string;
  ticket_type: string;
  issuer: string;
  status: string;
  description: string;
  voucher: string;
  voucher_issue: string;
  res_amount: string | null;
  res_seats: number;
  amount: string | null;
  amount_source: string;
  amount_override: string | null;
  no_show: boolean;
  charge: string | null;
  note: string;
  paid_id: number | null;
  passenger: string;
}

function toRow(r: DbRow): AgencyReportRow {
  return {
    id: r.id,
    isoDate: r.iso_date,
    departTime: r.depart_time,
    departMin: Number(r.depart_min),
    route: r.route,
    seat: r.seat,
    resNo: r.res_no,
    channel: r.channel as AgencyChannel,
    agencyKey: r.agency_key,
    agencyName: r.agency_name,
    region: r.region as AgencyRegion,
    codeKind: r.code_kind as AgencyCodeKind,
    ticketType: r.ticket_type,
    issuer: r.issuer,
    status: r.status,
    description: r.description,
    voucher: r.voucher,
    voucherIssue: (r.voucher_issue || "") as AgencyReportRow["voucherIssue"],
    resAmount: r.res_amount === null ? null : Number(r.res_amount),
    resSeats: Number(r.res_seats),
    amount: r.amount === null ? null : Number(r.amount),
    amountSource: r.amount_source as AgencyReportRow["amountSource"],
    amountOverride: r.amount_override === null ? null : Number(r.amount_override),
    noShow: Boolean(r.no_show),
    charge: r.charge === "charge" || r.charge === "free" ? r.charge : null,
    note: r.note ?? "",
    paidId: r.paid_id === null ? null : Number(r.paid_id),
    passenger: r.passenger ?? "",
  };
}

function seatSortNumber(seat: string): number {
  const n = Number(seat.replace(/\D+/g, ""));
  return Number.isFinite(n) ? n : 999;
}

export function sortRows(rows: AgencyReportRow[]): AgencyReportRow[] {
  return [...rows].sort(
    (a, b) =>
      a.isoDate.localeCompare(b.isoDate) ||
      a.departMin - b.departMin ||
      a.route.localeCompare(b.route) ||
      a.resNo.localeCompare(b.resNo) ||
      seatSortNumber(a.seat) - seatSortNumber(b.seat)
  );
}

export async function getMonthRows(
  month: string,
  filter: { region?: AgencyRegion; agencyKey?: string } = {}
): Promise<AgencyReportRow[]> {
  const sql = getSql();
  if (!sql) throw new Error("Database is not configured.");
  await ensureAgencySchema();
  const { from, to } = monthRange(month);
  const region = filter.region ?? null;
  const agencyKey = filter.agencyKey ?? null;
  const rows = await sql`
    SELECT id, iso_date, depart_time, depart_min, route, seat, res_no, channel, agency_key, agency_name,
           region, code_kind, ticket_type, issuer, status, description, voucher, voucher_issue,
           res_amount, res_seats, amount, amount_source, amount_override, no_show, charge, note,
           paid_id, passenger
    FROM ks_agency_seats
    WHERE iso_date >= ${from} AND iso_date <= ${to}
      AND (${region}::text IS NULL OR region = ${region})
      AND (${agencyKey}::text IS NULL OR agency_key = ${agencyKey})
  `;
  return sortRows((rows as unknown as DbRow[]).map(toRow));
}

/** Unpaid seats of one agency from any month, up to and including a date. */
export async function getUnpaidRowsThrough(
  agencyKey: string,
  throughIsoDate: string
): Promise<AgencyReportRow[]> {
  const sql = getSql();
  if (!sql) throw new Error("Database is not configured.");
  await ensureAgencySchema();
  const rows = await sql`
    SELECT id, iso_date, depart_time, depart_min, route, seat, res_no, channel, agency_key, agency_name,
           region, code_kind, ticket_type, issuer, status, description, voucher, voucher_issue,
           res_amount, res_seats, amount, amount_source, amount_override, no_show, charge, note,
           paid_id, passenger
    FROM ks_agency_seats
    WHERE agency_key = ${agencyKey} AND paid_id IS NULL AND iso_date <= ${throughIsoDate}
  `;
  return sortRows((rows as unknown as DbRow[]).map(toRow));
}

export async function getRowsByIds(ids: string[]): Promise<AgencyReportRow[]> {
  if (ids.length === 0) return [];
  const sql = getSql();
  if (!sql) throw new Error("Database is not configured.");
  await ensureAgencySchema();
  const rows = await sql`
    SELECT id, iso_date, depart_time, depart_min, route, seat, res_no, channel, agency_key, agency_name,
           region, code_kind, ticket_type, issuer, status, description, voucher, voucher_issue,
           res_amount, res_seats, amount, amount_source, amount_override, no_show, charge, note,
           paid_id, passenger
    FROM ks_agency_seats
    WHERE id = ANY(${ids})
  `;
  return sortRows((rows as unknown as DbRow[]).map(toRow));
}

export async function getPayments(agencyKey: string): Promise<AgencyPayment[]> {
  const sql = getSql();
  if (!sql) return [];
  await ensureAgencySchema();
  const rows = await sql`
    SELECT id, agency_key, paid_on, pcs, amount, created_at
    FROM ks_agency_payments
    WHERE agency_key = ${agencyKey}
    ORDER BY paid_on DESC, id DESC
    LIMIT 60
  `;
  return (
    rows as Array<{
      id: number;
      agency_key: string;
      paid_on: string;
      pcs: number;
      amount: string;
      created_at: string | Date;
    }>
  ).map((r) => ({
    id: Number(r.id),
    agencyKey: r.agency_key,
    paidOn: r.paid_on,
    pcs: Number(r.pcs),
    amount: Number(r.amount),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function getPaymentsByIds(ids: number[]): Promise<Map<number, AgencyPayment>> {
  const map = new Map<number, AgencyPayment>();
  if (ids.length === 0) return map;
  const sql = getSql();
  if (!sql) return map;
  await ensureAgencySchema();
  const rows = await sql`
    SELECT id, agency_key, paid_on, pcs, amount, created_at FROM ks_agency_payments WHERE id = ANY(${ids})
  `;
  for (const r of rows as Array<{
    id: number;
    agency_key: string;
    paid_on: string;
    pcs: number;
    amount: string;
    created_at: string | Date;
  }>) {
    map.set(Number(r.id), {
      id: Number(r.id),
      agencyKey: r.agency_key,
      paidOn: r.paid_on,
      pcs: Number(r.pcs),
      amount: Number(r.amount),
      createdAt: new Date(r.created_at).toISOString(),
    });
  }
  return map;
}

export async function setDecision(params: {
  ids: string[];
  charge?: AgencyChargeDecision | "clear";
  note?: string;
  amountOverride?: number | null | "clear";
}): Promise<number> {
  const { ids } = params;
  if (ids.length === 0) return 0;
  const sql = getSql();
  if (!sql) throw new Error("Database is not configured.");
  await ensureAgencySchema();

  let touched = 0;
  if (params.charge !== undefined) {
    const value = params.charge === "clear" ? null : params.charge;
    const res = await sql`
      UPDATE ks_agency_seats SET charge = ${value} WHERE id = ANY(${ids}) AND paid_id IS NULL
      RETURNING id
    `;
    touched = Math.max(touched, res.length);
  }
  if (params.note !== undefined) {
    const res = await sql`
      UPDATE ks_agency_seats SET note = ${params.note.slice(0, 300)} WHERE id = ANY(${ids}) RETURNING id
    `;
    touched = Math.max(touched, res.length);
  }
  if (params.amountOverride !== undefined) {
    const value =
      params.amountOverride === "clear" || params.amountOverride === null
        ? null
        : Number(params.amountOverride);
    const res = await sql`
      UPDATE ks_agency_seats SET amount_override = ${value} WHERE id = ANY(${ids}) AND paid_id IS NULL
      RETURNING id
    `;
    touched = Math.max(touched, res.length);
  }
  return touched;
}

export async function markPaid(params: {
  agencyKey: string;
  rows: AgencyReportRow[];
  paidOn: string;
}): Promise<{ paymentId: number; pcs: number; amount: number }> {
  const sql = getSql();
  if (!sql) throw new Error("Database is not configured.");
  await ensureAgencySchema();
  const eligible = params.rows.filter(
    (r) => r.agencyKey === params.agencyKey && r.paidId === null && isCountedRow(r)
  );
  if (eligible.length === 0) throw new Error("No unpaid counted seats selected.");
  const amount = roundMoney(eligible.reduce((sum, r) => sum + effectiveAmount(r), 0));
  const ids = eligible.map((r) => r.id);

  const inserted = await sql`
    INSERT INTO ks_agency_payments (agency_key, paid_on, pcs, amount)
    VALUES (${params.agencyKey}, ${params.paidOn}, ${eligible.length}, ${amount})
    RETURNING id
  `;
  const paymentId = Number((inserted[0] as { id: number }).id);
  await sql`
    UPDATE ks_agency_seats SET paid_id = ${paymentId} WHERE id = ANY(${ids}) AND paid_id IS NULL
  `;
  return { paymentId, pcs: eligible.length, amount };
}

export async function undoPayment(paymentId: number): Promise<void> {
  const sql = getSql();
  if (!sql) throw new Error("Database is not configured.");
  await ensureAgencySchema();
  await sql`UPDATE ks_agency_seats SET paid_id = NULL WHERE paid_id = ${paymentId}`;
  await sql`DELETE FROM ks_agency_payments WHERE id = ${paymentId}`;
}

export function buildSummary(rows: AgencyReportRow[]): AgencySummaryItem[] {
  const groups = new Map<string, AgencyReportRow[]>();
  for (const row of rows) {
    const list = groups.get(row.agencyKey) ?? [];
    list.push(row);
    groups.set(row.agencyKey, list);
  }

  const items: AgencySummaryItem[] = [];
  for (const [agencyKey, list] of groups) {
    const first = list[0];
    let totalPcs = 0;
    let totalAmount = 0;
    let paidPcs = 0;
    let paidAmount = 0;
    let pendingNoShow = 0;
    let issues = 0;

    for (const row of list) {
      if (isPendingDecision(row)) pendingNoShow += 1;
      if (isPaidRow(row) && row.amountSource === "none" && row.amount === null) issues += 1;
      if (!isCountedRow(row)) continue;
      const amt = effectiveAmount(row);
      totalPcs += 1;
      totalAmount += amt;
      if (row.paidId !== null) {
        paidPcs += 1;
        paidAmount += amt;
      }
    }
    if (first.codeKind === "voucher") {
      const { rowIssues, gaps } = analyzeVouchers(list);
      issues += rowIssues.size + gaps.length;
    }
    issues += list.filter((r) => r.status === "on_hold").length;

    items.push({
      agencyKey,
      agencyName: first.agencyName,
      region: first.region,
      channel: first.channel,
      codeKind: first.codeKind,
      totalPcs,
      totalAmount: roundMoney(totalAmount),
      paidPcs,
      paidAmount: roundMoney(paidAmount),
      unpaidPcs: totalPcs - paidPcs,
      unpaidAmount: roundMoney(totalAmount - paidAmount),
      pendingNoShow,
      issues,
    });
  }

  const channelRank: Record<string, number> = { app: 0, redbus: 1, bookmebus: 2, agency: 3 };
  return items.sort(
    (a, b) =>
      (channelRank[a.channel] ?? 9) - (channelRank[b.channel] ?? 9) ||
      a.agencyName.localeCompare(b.agencyName)
  );
}
