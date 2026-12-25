import { getBookMeBusHttpContext } from "@/lib/bookmebus-bot";
import { getBoardingGridSnapshot, getBoardingSheetAnnotations } from "@/lib/boarding-store";
import { classifySeat } from "@/lib/agency-report/config";
import { assignVouchersToSeats } from "@/lib/agency-report/voucher";
import { getKnownDetailAmounts, upsertSeats, type SeatUpsert } from "@/lib/agency-report/store";
import { getCurrentPhnomPenhIsoDate } from "@/lib/db";

/**
 * Pulls one day of BookMeBus seats and stores them in the Agency Report tables.
 * Read-only against BookMeBus and the boarding store (nothing in boarding is written).
 */

const LOC_SHORT: Record<number, string> = { 1: "PP", 2: "SR", 6: "KP", 7: "MDK" };

/** Directions that carry agency / OTA tickets. */
const SCAN_ROUTES: Array<[number, number]> = [
  [1, 6],
  [6, 1],
  [1, 2],
  [2, 1],
  [1, 7],
  [7, 1],
];

interface RawCell {
  label?: string;
  status?: number | string | null;
  fare?: number | string | null;
  amount?: number | string | null;
  name?: string | null;
  reservation_status?: string | null;
  reservation_number?: string | number | null;
  reservation_token?: string | null;
  reservation_issuer?: string | null;
  reservation_ticket_type?: string | null;
  reservation_agency_name?: string | null;
  reservation_description?: string | null;
  reservation_journey_code?: string | null;
}

interface RawTrip {
  id: string | number;
  attributes?: {
    trip_id?: number;
    from_stop_id?: number;
    to_stop_id?: number;
    departure_time?: string | number;
    stop_times?: Array<{ stop_id?: number; departure_time?: number; stop?: { id?: number } }>;
  };
}

interface TripInfo {
  tripId: number;
  fromStopId: number;
  toStopId: number;
  departTime: string;
  departMin: number;
}

interface LayoutJson {
  attributes?: {
    stop_times?: Array<{
      is_last_stop?: boolean | null;
      stop?: { id?: number };
      layouts?: Record<string, Array<Array<RawCell | null>>>;
    }>;
    layouts?: Record<string, Record<string, Array<Array<RawCell | null>>>>;
  };
}

interface SeatRecord {
  label: string;
  resNo: string;
  status: "paid" | "on_hold";
  token: string;
  ticketType: string;
  agencyName: string;
  issuer: string;
  description: string;
  passenger: string;
  cellAmount: number | null;
  journey: string;
}

export interface AgencySyncResult {
  ok: boolean;
  message?: string;
  isoDate: string;
  trips: number;
  seats: number;
  reservations: number;
  detailFetched: number;
  warnings: string[];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function secondsToTime(seconds: number): { text: string; minutes: number } {
  const total = Math.floor(seconds / 60) % (24 * 60);
  const h24 = Math.floor(total / 60);
  const m = total % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { text: `${pad2(h12)}:${pad2(m)} ${period}`, minutes: total };
}

function parseTimeText(raw: string): { text: string; minutes: number } | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const period = m[3]?.toUpperCase();
  if (period === "PM" && h < 12) h += 12;
  if (period === "AM" && h === 12) h = 0;
  return secondsToTime((h * 60 + min) * 60);
}

function mapTrips(raw: RawTrip[]): TripInfo[] {
  const out: TripInfo[] = [];
  for (const trip of raw) {
    const a = trip.attributes;
    if (!a) continue;
    const st = a.stop_times ?? [];
    const tripId = Number(a.trip_id ?? trip.id);
    const from = Number(a.from_stop_id ?? st[0]?.stop_id ?? st[0]?.stop?.id);
    const to = Number(a.to_stop_id ?? st[st.length - 1]?.stop_id ?? st[st.length - 1]?.stop?.id);
    if (![tripId, from, to].every(Number.isFinite)) continue;
    let time: { text: string; minutes: number } | null = null;
    if (typeof a.departure_time === "string") time = parseTimeText(a.departure_time);
    else if (typeof a.departure_time === "number") time = secondsToTime(a.departure_time);
    else if (typeof st[0]?.departure_time === "number") time = secondsToTime(st[0].departure_time);
    out.push({
      tripId,
      fromStopId: from,
      toStopId: to,
      departTime: time?.text ?? "",
      departMin: time?.minutes ?? 0,
    });
  }
  return out.sort((x, y) => x.departMin - y.departMin);
}

function normalizeStatus(cell: RawCell): "paid" | "on_hold" | null {
  const res = String(cell.reservation_status ?? "").trim().toLowerCase();
  const resNo = String(cell.reservation_number ?? "").trim();
  const raw = Number(cell.status ?? 0);
  if (!resNo) return null;
  if (res.includes("cancel") || res.includes("void") || res.includes("refund")) return null;
  if (res.includes("hold") || raw === 2) return "on_hold";
  return "paid";
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(String(value).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function cellToRecord(cell: RawCell): SeatRecord | null {
  const label = String(cell.label ?? "").trim();
  const status = normalizeStatus(cell);
  if (!label || !status) return null;
  return {
    label,
    resNo: String(cell.reservation_number ?? "").trim().replace(/^R-/i, ""),
    status,
    token: String(cell.reservation_token ?? "").trim(),
    ticketType: String(cell.reservation_ticket_type ?? "").trim(),
    agencyName: String(cell.reservation_agency_name ?? "").trim(),
    issuer: String(cell.reservation_issuer ?? "").trim(),
    description: String(cell.reservation_description ?? "").trim(),
    passenger: String(cell.name ?? "").trim(),
    cellAmount: toNumber(cell.amount),
    journey: String(cell.reservation_journey_code ?? "").trim(),
  };
}

function extractCells(layout: LayoutJson, fromStopId: number): RawCell[] {
  const attrs = layout.attributes;
  if (!attrs) return [];
  const stopTimes = attrs.stop_times ?? [];
  const match =
    stopTimes.find((s) => s.stop?.id === fromStopId && s.layouts && !s.is_last_stop) ??
    stopTimes.find((s) => s.layouts && Object.keys(s.layouts).length > 0 && !s.is_last_stop);

  const byLabel = new Map<string, RawCell>();
  if (match?.layouts) {
    for (const rows of Object.values(match.layouts)) {
      for (const row of rows) {
        for (const cell of row) {
          if (cell?.label) byLabel.set(String(cell.label).trim(), cell);
        }
      }
    }
  }

  let grid: Array<Array<RawCell | null>> = [];
  const top = attrs.layouts;
  if (top && Object.keys(top).length > 0) {
    const stopLayouts = top[String(fromStopId)] ?? top[Object.keys(top)[0]];
    if (stopLayouts && Object.keys(stopLayouts).length > 0) {
      grid = stopLayouts[Object.keys(stopLayouts)[0]] ?? [];
    }
  }
  if (grid.length === 0 && match?.layouts) {
    const keys = Object.keys(match.layouts);
    if (keys.length > 0) grid = match.layouts[keys[0]] ?? [];
  }

  const cells: RawCell[] = [];
  for (const row of grid) {
    for (const cell of row) {
      if (!cell?.label) continue;
      const richer = byLabel.get(String(cell.label).trim());
      cells.push(richer ? { ...richer, ...cell } : cell);
    }
  }
  return cells;
}

interface HttpCtx {
  baseUrl: string;
  getCookie: () => string;
  refresh: () => Promise<boolean>;
}

async function authedFetch(ctx: HttpCtx, url: string, json: boolean): Promise<Response> {
  const run = () =>
    fetch(url, {
      headers: {
        Cookie: ctx.getCookie(),
        Accept: json ? "application/json, text/javascript, */*; q=0.01" : "text/html",
        ...(json ? { "X-Requested-With": "XMLHttpRequest" } : {}),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
  let res = await run();
  const loc = res.headers.get("location") ?? "";
  if ((res.status >= 300 && res.status < 400 && loc.includes("/sessions/new")) || res.status === 401 || res.status === 403) {
    if (await ctx.refresh()) res = await run();
  }
  return res;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** Reads the real "Amount" (after discount) from a reservation detail page. */
export function parseDetailAmount(html: string): number | null {
  const re =
    /<label[^>]*class="[^"]*info-label[^"]*"[^>]*>([\s\S]*?)<\/label>\s*<p[^>]*class="[^"]*info-value[^"]*"[^>]*>([\s\S]*?)<\/p>/gi;
  for (const m of html.matchAll(re)) {
    if (stripTags(m[1]).toLowerCase() === "amount") {
      return toNumber(stripTags(m[2]));
    }
  }
  return null;
}

async function fetchDetailAmount(ctx: HttpCtx, token: string): Promise<number | null> {
  if (!token) return null;
  try {
    const res = await authedFetch(
      ctx,
      `${ctx.baseUrl}/en/admin/reservations/${encodeURIComponent(token)}?cur_code=usd`,
      false
    );
    if (!res.ok) return null;
    return parseDetailAmount(await res.text());
  } catch {
    return null;
  }
}

function journeyLabel(code: string, fromId: number, toId: number): string {
  const fallback = `${LOC_SHORT[fromId] ?? fromId}-${LOC_SHORT[toId] ?? toId}`;
  const cleaned = code.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2,4}-[A-Z]{2,4}$/.test(cleaned)) return fallback;
  return cleaned.replace("PNH", "PP").replace("REP", "SR");
}

export async function syncAgencyDay(isoDate: string, deviceId: string | null): Promise<AgencySyncResult> {
  const result: AgencySyncResult = {
    ok: false,
    isoDate,
    trips: 0,
    seats: 0,
    reservations: 0,
    detailFetched: 0,
    warnings: [],
  };
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    result.message = "Invalid date (expected YYYY-MM-DD).";
    return result;
  }
  const bmbDate = `${m[3]}/${m[2]}/${m[1]}`;

  const ctxRes = await getBookMeBusHttpContext(deviceId);
  if (!ctxRes.ok) {
    result.message = ctxRes.message;
    return result;
  }
  const ctx: HttpCtx = ctxRes;

  const today = getCurrentPhnomPenhIsoDate();
  const tomorrow = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)) + 1));
  const tomorrowBmb = `${pad2(tomorrow.getUTCDate())}/${pad2(tomorrow.getUTCMonth() + 1)}/${tomorrow.getUTCFullYear()}`;

  interface TripTask {
    fromId: number;
    toId: number;
    trip: TripInfo;
  }

  const tasks: TripTask[] = [];
  for (const [fromId, toId] of SCAN_ROUTES) {
    const fetchTrips = async (date: string): Promise<TripInfo[]> => {
      const url = `${ctx.baseUrl}/admin/lite_trip_availabilities.json?on_date=${encodeURIComponent(date)}&origin_id=${fromId}&destination_id=${toId}&cur_code=usd&round_trip=false`;
      const res = await authedFetch(ctx, url, true);
      if (!res.ok) return [];
      const raw = (await res.json()) as RawTrip[] | { data?: RawTrip[] };
      return mapTrips(Array.isArray(raw) ? raw : (raw.data ?? []));
    };
    try {
      let trips = await fetchTrips(bmbDate);
      if (trips.length === 0 && isoDate <= today) trips = await fetchTrips(tomorrowBmb);
      for (const trip of trips) tasks.push({ fromId, toId, trip });
    } catch (error) {
      result.warnings.push(
        `Trips ${LOC_SHORT[fromId]}-${LOC_SHORT[toId]}: ${error instanceof Error ? error.message : "failed"}`
      );
    }
  }
  result.trips = tasks.length;
  if (tasks.length === 0) {
    result.message = "No trips found for this date (check BookMeBus login).";
    return result;
  }

  interface TripSeats {
    task: TripTask;
    records: SeatRecord[];
    noShowLabels: Set<string>;
    ok: boolean;
  }

  const tripSeats = await mapLimit(tasks, 6, async (task): Promise<TripSeats> => {
    const { fromId, toId, trip } = task;
    const records = new Map<string, SeatRecord>();
    const noShowLabels = new Set<string>();
    let ok = true;
    try {
      const url = `${ctx.baseUrl}/admin/seat_layouts.json?trip_id=${trip.tripId}&from_stop_id=${trip.fromStopId}&to_stop_id=${trip.toStopId}&on_date=${isoDate}&show_all_stops=true&trip_check_in=1`;
      const res = await authedFetch(ctx, url, true);
      if (res.ok) {
        const layout = (await res.json()) as LayoutJson;
        for (const cell of extractCells(layout, trip.fromStopId)) {
          const rec = cellToRecord(cell);
          if (rec) records.set(`${rec.resNo}:${rec.label}`, rec);
        }
      } else {
        ok = false;
      }
    } catch {
      ok = false;
    }

    const sheetKey = `bmb:${isoDate}:${fromId}:${toId}:${trip.tripId}`;
    try {
      // Read-only: seats saved by the boarding list (covers trips that already departed).
      const snap = await getBoardingGridSnapshot(sheetKey);
      if (snap) {
        for (const row of snap.cells) {
          for (const seat of row) {
            if (!seat || !seat.reservationNumber) continue;
            const key = `${seat.reservationNumber}:${seat.label}`;
            if (records.has(key)) continue;
            if (seat.status !== "paid" && seat.status !== "on_hold") continue;
            const agencyMatch = seat.ticketType.match(/^(.*?)\s*\(([^)]+)\)$/);
            records.set(key, {
              label: seat.label,
              resNo: seat.reservationNumber,
              status: seat.status,
              token: seat.reservationUrl.match(/reservations\/([A-Za-z0-9_-]{8,})/)?.[1] ?? "",
              ticketType: agencyMatch ? agencyMatch[1] : seat.ticketType,
              agencyName: agencyMatch ? agencyMatch[2] : "",
              issuer: seat.issuer,
              description: seat.description,
              passenger: seat.passengerName,
              cellAmount: toNumber(seat.amount),
              journey: seat.direction,
            });
          }
        }
      }
      const notes = await getBoardingSheetAnnotations(sheetKey);
      for (const [label, status] of Object.entries(notes?.seatStatuses ?? {})) {
        if (status === "no_show") noShowLabels.add(label);
      }
    } catch {
      // boarding data is optional
    }
    return { task, records: [...records.values()], noShowLabels, ok };
  });

  const failed = tripSeats.filter((t) => !t.ok).length;
  if (failed > 0) result.warnings.push(`${failed} trip layout(s) could not be loaded.`);

  // Group by reservation (per trip) to count seats and assign vouchers.
  interface ResGroup {
    task: TripTask;
    resNo: string;
    seats: SeatRecord[];
    noShowLabels: Set<string>;
  }
  const groups = new Map<string, ResGroup>();
  for (const ts of tripSeats) {
    for (const rec of ts.records) {
      const key = `${ts.task.trip.tripId}:${ts.task.fromId}:${ts.task.toId}:${rec.resNo}`;
      const g = groups.get(key) ?? { task: ts.task, resNo: rec.resNo, seats: [], noShowLabels: ts.noShowLabels };
      g.seats.push(rec);
      groups.set(key, g);
    }
  }

  // Reservation amounts: reuse stored detail amounts, otherwise read the reservation page once.
  const classified = [...groups.values()].filter((g) =>
    classifySeat({
      ticketType: g.seats[0].ticketType,
      agencyName: g.seats[0].agencyName,
      issuer: g.seats[0].issuer,
      fromId: g.task.fromId,
      toId: g.task.toId,
    })
  );
  const resNos = [...new Set(classified.map((g) => g.resNo))];
  const known = await getKnownDetailAmounts(resNos);
  const needDetail = new Map<string, string>();
  for (const g of classified) {
    if (known.has(g.resNo)) continue;
    const token = g.seats.find((s) => s.token)?.token ?? "";
    if (token) needDetail.set(g.resNo, token);
  }
  const fetchedAmounts = new Map<string, number | null>();
  await mapLimit([...needDetail.entries()], 6, async ([resNo, token]) => {
    fetchedAmounts.set(resNo, await fetchDetailAmount(ctx, token));
  });
  result.detailFetched = needDetail.size;

  const upserts = new Map<string, SeatUpsert>();
  for (const g of classified) {
    const first = g.seats[0];
    const cls = classifySeat({
      ticketType: first.ticketType,
      agencyName: first.agencyName,
      issuer: first.issuer,
      fromId: g.task.fromId,
      toId: g.task.toId,
    });
    if (!cls) continue;

    const seats = [...g.seats].sort((a, b) => Number(a.label) - Number(b.label) || a.label.localeCompare(b.label));
    const seatLabels = seats.map((s) => s.label);
    const description = seats.find((s) => s.description)?.description ?? "";

    let resAmount: number | null = null;
    let resSeats = seats.length;
    let source: "detail" | "cell" | "none" = "none";
    const knownAmt = known.get(g.resNo);
    if (knownAmt) {
      resAmount = knownAmt.resAmount;
      resSeats = knownAmt.resSeats || seats.length;
      source = "detail";
    } else if (fetchedAmounts.get(g.resNo) != null) {
      resAmount = fetchedAmounts.get(g.resNo) ?? null;
      source = "detail";
    } else {
      const cellTotal = seats.reduce((sum, s) => sum + (s.cellAmount ?? 0), 0);
      if (cellTotal > 0) {
        resAmount = cellTotal;
        source = "cell";
      }
    }
    const perSeat = resAmount === null ? null : Math.round((resAmount / Math.max(resSeats, 1)) * 100) / 100;

    const vouchers =
      cls.codeKind === "voucher"
        ? assignVouchersToSeats(description, seatLabels)
        : { vouchers: seatLabels.map(() => ""), issue: "" as const };

    seats.forEach((seat, index) => {
      const id = `${g.resNo}:${seat.label}`;
      upserts.set(id, {
        id,
        iso_date: isoDate,
        depart_time: g.task.trip.departTime,
        depart_min: g.task.trip.departMin,
        from_id: g.task.fromId,
        to_id: g.task.toId,
        trip_id: g.task.trip.tripId,
        route: journeyLabel(seat.journey, g.task.fromId, g.task.toId),
        seat: seat.label,
        res_no: g.resNo,
        channel: cls.channel,
        agency_key: cls.agencyKey,
        agency_name: cls.agencyName,
        region: cls.region,
        code_kind: cls.codeKind,
        ticket_type: seat.ticketType,
        issuer: seat.issuer,
        status: seat.status,
        description,
        voucher: cls.codeKind === "reservation" ? g.resNo : (vouchers.vouchers[index] ?? ""),
        voucher_issue: cls.codeKind === "voucher" ? vouchers.issue : "",
        res_amount: resAmount,
        res_seats: resSeats,
        amount: perSeat,
        amount_source: source,
        no_show: g.noShowLabels.has(seat.label),
        passenger: seat.passenger,
      });
    });
  }

  const rows = [...upserts.values()];
  await upsertSeats(rows);
  result.seats = rows.length;
  result.reservations = new Set(rows.map((r) => r.res_no)).size;
  result.ok = true;
  return result;
}
