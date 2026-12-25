import { buildXlsx, type XlsxCell, type XlsxSheet } from "@/lib/agency-report/xlsx";
import type { AgencyPayment, AgencyReportRow } from "@/lib/agency-report/shared";
import {
  REGION_LABELS,
  effectiveAmount,
  isCountedRow,
  isoToDisplayDate,
  roundMoney,
  type AgencyRegion,
} from "@/lib/agency-report/shared";

function note(row: AgencyReportRow): string {
  const parts: string[] = [];
  if (row.noShow) parts.push(row.charge === "free" ? "NO-SHOW (not charged)" : "NO-SHOW");
  if (row.status === "on_hold") parts.push("ON HOLD");
  if (row.amountOverride !== null) parts.push("price edited");
  if (row.note) parts.push(row.note);
  return parts.join(" | ");
}

function tripSheet(name: string, rows: AgencyReportRow[], payments: Map<number, AgencyPayment>): XlsxSheet {
  const groups = new Map<string, { row: AgencyReportRow; qty: number; amount: number; paid: boolean }>();
  for (const row of rows) {
    if (!isCountedRow(row)) continue;
    const key = `${row.isoDate}|${row.departMin}|${row.route}`;
    const g = groups.get(key) ?? { row, qty: 0, amount: 0, paid: true };
    g.qty += 1;
    g.amount += effectiveAmount(row);
    if (row.paidId === null) g.paid = false;
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort(
    (a, b) =>
      a.row.isoDate.localeCompare(b.row.isoDate) ||
      a.row.route.localeCompare(b.row.route) ||
      a.row.departMin - b.row.departMin
  );
  const out: XlsxCell[][] = [["Date", "Time", "Route", "Qty", "Amount", "Paid"]];
  let qty = 0;
  let amount = 0;
  for (const g of sorted) {
    out.push([
      isoToDisplayDate(g.row.isoDate),
      g.row.departTime,
      g.row.route,
      g.qty,
      roundMoney(g.amount),
      g.paid ? "PAID" : "",
    ]);
    qty += g.qty;
    amount += g.amount;
  }
  out.push([]);
  out.push(["TOTAL", "", "", qty, roundMoney(amount), ""]);
  void payments;
  return { name, rows: out, widths: [12, 11, 10, 8, 12, 8], boldRows: [out.length - 1] };
}

function ledgerSheet(
  name: string,
  rows: AgencyReportRow[],
  payments: Map<number, AgencyPayment>,
  codeHeader: string
): XlsxSheet {
  const out: XlsxCell[][] = [["Date", "Seat", "Time", "Route", codeHeader, "Amount", "Note", "Paid"]];
  let pcs = 0;
  let amount = 0;
  let unpaidPcs = 0;
  let unpaidAmount = 0;
  for (const row of rows) {
    if (row.status !== "paid") continue;
    const counted = isCountedRow(row);
    const amt = effectiveAmount(row);
    const pay = row.paidId !== null ? payments.get(row.paidId) : undefined;
    out.push([
      isoToDisplayDate(row.isoDate),
      row.seat,
      row.departTime,
      row.route,
      row.voucher || "",
      counted ? roundMoney(amt) : row.charge === "free" ? 0 : null,
      note(row),
      pay ? `PAID ${pay.paidOn}` : "",
    ]);
    if (counted) {
      pcs += 1;
      amount += amt;
      if (row.paidId === null) {
        unpaidPcs += 1;
        unpaidAmount += amt;
      }
    }
  }
  out.push([]);
  out.push(["TOTAL", "", "", "", `${pcs} pcs`, roundMoney(amount), "", ""]);
  out.push(["UNPAID", "", "", "", `${unpaidPcs} pcs`, roundMoney(unpaidAmount), "", ""]);
  return {
    name,
    rows: out,
    widths: [12, 7, 11, 9, 12, 11, 34, 16],
    boldRows: [out.length - 2, out.length - 1],
  };
}

export function buildRegionWorkbook(
  region: AgencyRegion,
  month: string,
  rows: AgencyReportRow[],
  payments: Map<number, AgencyPayment>
): { fileName: string; data: Buffer } {
  const byAgency = new Map<string, AgencyReportRow[]>();
  for (const row of rows) {
    const list = byAgency.get(row.agencyKey) ?? [];
    list.push(row);
    byAgency.set(row.agencyKey, list);
  }
  const rank: Record<string, number> = { app: 0, redbus: 1, bookmebus: 2, agency: 3 };
  const agencies = [...byAgency.values()].sort(
    (a, b) =>
      (rank[a[0].channel] ?? 9) - (rank[b[0].channel] ?? 9) ||
      a[0].agencyName.localeCompare(b[0].agencyName)
  );

  const sheets: XlsxSheet[] = [];
  for (const list of agencies) {
    const first = list[0];
    if (first.codeKind === "trip") {
      sheets.push(tripSheet(first.agencyName, list, payments));
    } else {
      sheets.push(
        ledgerSheet(
          first.agencyName,
          list,
          payments,
          first.codeKind === "voucher" ? "Voucher" : "Reservation"
        )
      );
    }
  }
  if (sheets.length === 0) {
    sheets.push({ name: "Empty", rows: [["No data for this month. Run Sync first."]] });
  }
  return {
    fileName: `Agency ${REGION_LABELS[region]} ${month}.xlsx`,
    data: buildXlsx(sheets),
  };
}

export function buildAgencyStatementWorkbook(
  agencyName: string,
  month: string,
  rows: AgencyReportRow[],
  payments: Map<number, AgencyPayment>
): { fileName: string; data: Buffer } {
  const safeName = (agencyName.replace(/[\\/?*[\]:"<>|]/g, " ").trim() || "Agency").slice(0, 60);
  const first = rows[0];
  let sheet: XlsxSheet;
  if (!first) {
    sheet = { name: safeName, rows: [["No data for this month. Run Sync first."]] };
  } else if (first.codeKind === "trip") {
    sheet = tripSheet(first.agencyName, rows, payments);
  } else {
    sheet = ledgerSheet(
      first.agencyName,
      rows,
      payments,
      first.codeKind === "voucher" ? "Voucher" : "Reservation"
    );
  }
  return {
    fileName: `${safeName} Statement ${month}.xlsx`,
    data: buildXlsx([sheet]),
  };
}
