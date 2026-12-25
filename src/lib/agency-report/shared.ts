/**
 * Types and pure helpers shared by the Agency Report server code and UI.
 * Contains no server-only imports.
 */

export type AgencyRegion = "phnompenh" | "kampot" | "siemreap";

export type AgencyChannel = "app" | "redbus" | "bookmebus" | "agency";

/**
 * trip        -> counted per bus trip (APP, REDBUS, BOOKMEBUS)
 * voucher     -> paper voucher code written in the BookMeBus description
 * reservation -> BookMeBus reservation number is the code (Website, 1 2 GO, SIMA, WOW NOW)
 */
export type AgencyCodeKind = "trip" | "voucher" | "reservation";

export type AgencyChargeDecision = "charge" | "free";

export const REGION_LABELS: Record<AgencyRegion, string> = {
  phnompenh: "Phnom Penh",
  kampot: "Kampot",
  siemreap: "Siem Reap",
};

export const REGION_ORDER: AgencyRegion[] = ["phnompenh", "kampot", "siemreap"];

export interface AgencyReportRow {
  id: string;
  isoDate: string;
  departTime: string;
  departMin: number;
  route: string;
  seat: string;
  resNo: string;
  channel: AgencyChannel;
  agencyKey: string;
  agencyName: string;
  region: AgencyRegion;
  codeKind: AgencyCodeKind;
  ticketType: string;
  issuer: string;
  status: string;
  description: string;
  voucher: string;
  voucherIssue: "" | "missing" | "count";
  resAmount: number | null;
  resSeats: number;
  amount: number | null;
  amountSource: "detail" | "cell" | "none";
  amountOverride: number | null;
  noShow: boolean;
  charge: AgencyChargeDecision | null;
  note: string;
  paidId: number | null;
  passenger: string;
}

export interface AgencyPayment {
  id: number;
  agencyKey: string;
  paidOn: string;
  pcs: number;
  amount: number;
  createdAt: string;
}

export interface AgencySummaryItem {
  agencyKey: string;
  agencyName: string;
  region: AgencyRegion;
  channel: AgencyChannel;
  codeKind: AgencyCodeKind;
  totalPcs: number;
  totalAmount: number;
  paidPcs: number;
  paidAmount: number;
  unpaidPcs: number;
  unpaidAmount: number;
  pendingNoShow: number;
  issues: number;
}

/** Seat is a confirmed, paid BookMeBus seat. */
export function isPaidRow(row: AgencyReportRow): boolean {
  return row.status === "paid";
}

/** No-show seat that still waits for the Charge / Don't charge decision. */
export function isPendingDecision(row: AgencyReportRow): boolean {
  return isPaidRow(row) && row.noShow && row.charge === null;
}

/** Amount that will be claimed for the seat (0 when marked free). */
export function effectiveAmount(row: AgencyReportRow): number {
  if (row.charge === "free") return 0;
  const base = row.amountOverride ?? row.amount ?? 0;
  return Number.isFinite(base) ? base : 0;
}

/** Seat counts toward totals (paid seat, not waiting for a no-show decision, not free). */
export function isCountedRow(row: AgencyReportRow): boolean {
  return isPaidRow(row) && !isPendingDecision(row) && row.charge !== "free";
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatMoney(value: number): string {
  return `$${roundMoney(value).toFixed(2)}`;
}

export function isoToDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${Number(m[3])}-${months[Number(m[2]) - 1] ?? m[2]}`;
}

/**
 * Detects problems with voucher sequences inside one agency's rows.
 * Returns per-row-id issue labels and sequence gap messages.
 */
export function analyzeVouchers(rows: AgencyReportRow[]): {
  rowIssues: Map<string, string[]>;
  gaps: string[];
} {
  const rowIssues = new Map<string, string[]>();
  const addIssue = (id: string, text: string) => {
    const list = rowIssues.get(id) ?? [];
    if (!list.includes(text)) list.push(text);
    rowIssues.set(id, list);
  };

  const withCode = rows
    .filter((r) => r.codeKind === "voucher" && isPaidRow(r))
    .map((r) => ({ row: r, num: r.voucher ? Number(r.voucher) : NaN }));

  for (const { row } of withCode) {
    if (row.voucherIssue === "missing") addIssue(row.id, "No voucher code in description");
    if (row.voucherIssue === "count") addIssue(row.id, "Codes in description do not match seats");
  }

  const seen = new Map<number, string[]>();
  for (const { row, num } of withCode) {
    if (!Number.isFinite(num)) continue;
    const list = seen.get(num) ?? [];
    list.push(row.id);
    seen.set(num, list);
  }
  for (const [num, ids] of seen) {
    if (ids.length > 1) {
      for (const id of ids) addIssue(id, `Duplicate voucher ${num}`);
    }
  }

  const gaps: string[] = [];
  const nums = [...seen.keys()].sort((a, b) => a - b);
  for (let i = 1; i < nums.length; i++) {
    const diff = nums[i] - nums[i - 1];
    // Large jumps usually mean a new voucher book, so only report small gaps.
    if (diff > 1 && diff <= 5) {
      const missing: number[] = [];
      for (let n = nums[i - 1] + 1; n < nums[i]; n++) missing.push(n);
      gaps.push(`Skipped voucher ${missing.join(", ")} (between ${nums[i - 1]} and ${nums[i]})`);
    }
  }
  return { rowIssues, gaps };
}
