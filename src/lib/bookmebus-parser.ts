import {
  BOOKMEBUS_BASE_URL,
  BOOKMEBUS_FALLBACK_CAMBODIA_E164,
  BOOKMEBUS_FALLBACK_CAMBODIA_PHONE,
  resolveBookMeBusAgency,
  resolveBookMeBusLocationId,
} from "@/constants/bookmebus";
import { normalizeDepartureTime } from "@/lib/parser";
import type { ParsedBookMeBusBooking } from "@/types/bookmebus";

export interface ClassifiedPhone {
  isForeign: boolean;
  cambodiaLocal: string;
  cambodiaE164: string;
  originalFormatted: string;
}

/**
 * Classifies whether a phone number is Cambodian (+855/855/0...) or from another country.
 * Foreign numbers use 012786000 during initial Hold and are then edited to originalFormatted.
 */
export function classifyPhone(rawPhone: string): ClassifiedPhone {
  const cleaned = rawPhone.trim().replace(/[^\d+]/g, "");
  if (!cleaned) {
    return {
      isForeign: false,
      cambodiaLocal: BOOKMEBUS_FALLBACK_CAMBODIA_PHONE,
      cambodiaE164: BOOKMEBUS_FALLBACK_CAMBODIA_E164,
      originalFormatted: BOOKMEBUS_FALLBACK_CAMBODIA_E164,
    };
  }

  const digits = cleaned.replace(/\+/g, "");

  // Explicit international prefix other than +855
  if (cleaned.startsWith("+") && !cleaned.startsWith("+855")) {
    return {
      isForeign: true,
      cambodiaLocal: BOOKMEBUS_FALLBACK_CAMBODIA_PHONE,
      cambodiaE164: BOOKMEBUS_FALLBACK_CAMBODIA_E164,
      originalFormatted: cleaned,
    };
  }

  // 00... international dial format (not 00855)
  if (digits.startsWith("00") && !digits.startsWith("00855")) {
    return {
      isForeign: true,
      cambodiaLocal: BOOKMEBUS_FALLBACK_CAMBODIA_PHONE,
      cambodiaE164: BOOKMEBUS_FALLBACK_CAMBODIA_E164,
      originalFormatted: `+${digits.slice(2)}`,
    };
  }

  // Cambodia +855 / 855 / 00855
  if (digits.startsWith("855") && digits.length >= 11 && digits.length <= 12) {
    const subscriber = digits.slice(3);
    const normalizedSub = subscriber.startsWith("0") ? subscriber.slice(1) : subscriber;
    return {
      isForeign: false,
      cambodiaLocal: `0${normalizedSub}`,
      cambodiaE164: `+855${normalizedSub}`,
      originalFormatted: `+855${normalizedSub}`,
    };
  }

  if (digits.startsWith("00855") && digits.length >= 13) {
    const subscriber = digits.slice(5);
    const normalizedSub = subscriber.startsWith("0") ? subscriber.slice(1) : subscriber;
    return {
      isForeign: false,
      cambodiaLocal: `0${normalizedSub}`,
      cambodiaE164: `+855${normalizedSub}`,
      originalFormatted: `+855${normalizedSub}`,
    };
  }

  // Local Cambodian mobile number: starts with 0 and 9-10 digits (e.g. 0979015886)
  if (digits.startsWith("0") && (digits.length === 9 || digits.length === 10)) {
    const subscriber = digits.slice(1);
    return {
      isForeign: false,
      cambodiaLocal: digits,
      cambodiaE164: `+855${subscriber}`,
      originalFormatted: `+855${subscriber}`,
    };
  }

  // Bare 8-9 digit subscriber number without leading 0 or +
  if (!cleaned.startsWith("+") && (digits.length === 8 || digits.length === 9)) {
    return {
      isForeign: false,
      cambodiaLocal: `0${digits}`,
      cambodiaE164: `+855${digits}`,
      originalFormatted: `+855${digits}`,
    };
  }

  // Anything else without +855 is treated as foreign
  return {
    isForeign: true,
    cambodiaLocal: BOOKMEBUS_FALLBACK_CAMBODIA_PHONE,
    cambodiaE164: BOOKMEBUS_FALLBACK_CAMBODIA_E164,
    originalFormatted: cleaned.startsWith("+") ? cleaned : `+${digits}`,
  };
}

/**
 * Builds the BookMeBus sell_tickets URL for a given DD/MM/YYYY date and origin/destination IDs.
 */
export function buildBookMeBusSellTicketsUrl(
  bookmebusDate: string,
  fromId: number | null,
  toId: number | null
): string {
  if (!bookmebusDate || fromId === null || toId === null) {
    return `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?cur_code=usd`;
  }
  const params = new URLSearchParams({
    origin: String(fromId),
    destination: String(toId),
    on_date: bookmebusDate,
    round_trip: "false",
  });
  return `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?${params.toString()}`;
}

const SHORT_MONTH_MAP: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};

function extractBookMeBusDateFromLiveDepart(rawDepart: string): string {
  const trimmed = rawDepart.trim();
  if (!trimmed) return "";

  const dmy = trimmed.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (dmy) {
    return `${dmy[1].padStart(2, "0")}/${dmy[2].padStart(2, "0")}/${dmy[3]}`;
  }

  const ymd = trimmed.match(/\b(\d{4})[/-](\d{1,2})[/-](\d{1,2})\b/);
  if (ymd) {
    return `${ymd[3].padStart(2, "0")}/${ymd[2].padStart(2, "0")}/${ymd[1]}`;
  }

  const monthDayYear = trimmed.match(
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i
  );
  if (monthDayYear) {
    const m = SHORT_MONTH_MAP[monthDayYear[1].toLowerCase()];
    if (m) return `${monthDayYear[2].padStart(2, "0")}/${m}/${monthDayYear[3]}`;
  }

  const dayMonthYear = trimmed.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*,?\s+(\d{4})\b/i
  );
  if (dayMonthYear) {
    const m = SHORT_MONTH_MAP[dayMonthYear[2].toLowerCase()];
    if (m) return `${dayMonthYear[1].padStart(2, "0")}/${m}/${dayMonthYear[3]}`;
  }

  return "";
}

/**
 * Builds the BookMeBus Sell Tickets URL (showing all seats for that route & departure date)
 * from the live reservations table's Trip and Depart strings.
 */
export function buildBookMeBusSellTicketsUrlFromLiveRow(trip: string, depart: string): string {
  const parts = trip
    .split(/\s*(?:→|->|—|–|-|\bto\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const fromId = parts.length >= 2 ? resolveBookMeBusLocationId(parts[0]) : null;
  const toId = parts.length >= 2 ? resolveBookMeBusLocationId(parts[1]) : null;
  const bookmebusDate = extractBookMeBusDateFromLiveDepart(depart);
  return buildBookMeBusSellTicketsUrl(bookmebusDate, fromId, toId);
}

/**
 * Builds an in-app /boarding URL for the given live reservation row's route, date, and time.
 */
export function buildBoardingUrlFromLiveRow(trip: string, depart: string): string {
  const parts = trip
    .split(/\s*(?:→|->|—|–|-|\bto\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const fromId = parts.length >= 2 ? resolveBookMeBusLocationId(parts[0]) : null;
  const toId = parts.length >= 2 ? resolveBookMeBusLocationId(parts[1]) : null;
  const bookmebusDate = extractBookMeBusDateFromLiveDepart(depart);
  if (fromId === null || toId === null || !bookmebusDate) {
    return "/boarding";
  }
  const params = new URLSearchParams({
    origin: String(fromId),
    destination: String(toId),
    date: bookmebusDate,
  });
  const timeMatch = depart.match(/\b(\d{1,2}:\d{2}\s*(?:AM|PM))\b/i);
  if (timeMatch?.[1]) {
    const normalizedTime = normalizeDepartureTime(timeMatch[1]);
    if (normalizedTime) {
      params.set("time", normalizedTime);
    }
  }
  return `/boarding?${params.toString()}`;
}

function parseBookMeBusDate(rawDate: string): {
  bookmebusDate: string;
  isoDate: string;
} {
  const trimmed = rawDate.trim();
  if (!trimmed) return { bookmebusDate: "", isoDate: "" };

  // YYYY-MM-DD or YYYY/MM/DD
  const ymd = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (ymd) {
    const y = ymd[1];
    const m = ymd[2].padStart(2, "0");
    const d = ymd[3].padStart(2, "0");
    return { bookmebusDate: `${d}/${m}/${y}`, isoDate: `${y}-${m}-${d}` };
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) {
    const d = dmy[1].padStart(2, "0");
    const m = dmy[2].padStart(2, "0");
    const y = dmy[3];
    return { bookmebusDate: `${d}/${m}/${y}`, isoDate: `${y}-${m}-${d}` };
  }

  // DD-Mon-YYYY or DD Mon YYYY (e.g. 10-Dec-2026)
  const dMonY = trimmed.match(
    /^(\d{1,2})[\s/-]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,/-]+(\d{4})/i
  );
  if (dMonY) {
    const d = dMonY[1].padStart(2, "0");
    const m = SHORT_MONTH_MAP[dMonY[2].toLowerCase()];
    const y = dMonY[3];
    if (m) {
      return { bookmebusDate: `${d}/${m}/${y}`, isoDate: `${y}-${m}-${d}` };
    }
  }

  return { bookmebusDate: "", isoDate: "" };
}

function parseBookMeBusSeats(rawSeatLine: string): string[] {
  if (!rawSeatLine.trim()) return [];
  // Remove parenthetical annotations such as "( - )" or "(Cambodian - Adult)"
  const stripped = rawSeatLine.replace(/\([^)]*\)/g, " ");
  return stripped
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function advanceNewline(source: string, index: number): number {
  let pos = index;
  while (pos < source.length && source[pos] === "\n") {
    pos++;
  }
  return pos;
}

function splitBookMeBusBlocks(input: string): string[] {
  const normalized = input.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const rawAnchors: number[] = [];
  const txAnchors: number[] = [];

  for (const m of normalized.matchAll(/(?:^|\n)\s*Transaction ID\s*:/gi)) {
    if (typeof m.index === "number") {
      const start = advanceNewline(normalized, m.index);
      txAnchors.push(start);
      rawAnchors.push(start);
    }
  }

  for (const m of normalized.matchAll(/(?:^|\n)\s*Ticket ID\s*:/gi)) {
    if (typeof m.index !== "number") continue;
    const start = advanceNewline(normalized, m.index);
    const prevTx = txAnchors.filter((pos) => pos < start).pop();
    if (typeof prevTx === "number") {
      const between = normalized.slice(prevTx, start);
      const hasBodyFieldsBetween =
        /(?:^|\n)\s*(?:Direction|Departure|Seat Number|By|Tel)\s*:/i.test(between);
      if (!hasBodyFieldsBetween) {
        continue;
      }
    }
    rawAnchors.push(start);
  }

  const redBusHeaderAnchors: number[] = [];
  for (const m of normalized.matchAll(
    /(?:^|\n)\s*✅?\s*(?:សំបុត្រថ្មី\s*redBus|New\s+Ticket\s+Booked\s+on\s+redBus)/gi
  )) {
    if (typeof m.index === "number") {
      const start = advanceNewline(normalized, m.index);
      redBusHeaderAnchors.push(start);
      rawAnchors.push(start);
    }
  }

  for (const m of normalized.matchAll(
    /(?:^|\n)\s*(?:ព័ត៌មានលម្អិត\s*\/\s*Trip\s*Details|ឈ្មោះអ្នកដំណើរ\s*\/\s*Passenger\s*Name)\s*:/gi
  )) {
    if (typeof m.index !== "number") continue;
    const start = advanceNewline(normalized, m.index);
    const prevRedBus = redBusHeaderAnchors.filter((pos) => pos < start).pop();
    if (typeof prevRedBus === "number") {
      const between = normalized.slice(prevRedBus, start);
      const hasBodyFieldsBetween =
        /(?:^|\n)\s*(?:[^\n]*\bPNR|[^\n]*\bPhone|លេខកូដកក់|លេខអតិថិជន)\s*:/i.test(between);
      if (!hasBodyFieldsBetween) {
        continue;
      }
    }
    rawAnchors.push(start);
  }

  const anchors = Array.from(new Set(rawAnchors)).sort((a, b) => a - b);
  if (anchors.length > 1) {
    const blocks: string[] = [];
    for (let i = 0; i < anchors.length; i++) {
      const start = anchors[i];
      const end = i + 1 < anchors.length ? anchors[i + 1] : normalized.length;
      const slice = normalized.slice(start, end).trim();
      if (slice) blocks.push(slice);
    }
    return blocks;
  }

  return [normalized];
}

function isRedBusPhoneText(text: string): boolean {
  return (
    (/redBus/i.test(text) && (/\bPNR\s*:/i.test(text) || /លេខកូដកក់/i.test(text))) ||
    (/\bPNR\s*:/i.test(text) && (/\bPhone\s*:/i.test(text) || /លេខអតិថិជន/i.test(text)))
  );
}

function parseRedBusPhoneBlock(block: string): ParsedBookMeBusBooking | null {
  const rawPnr =
    block.match(/(?:^|\n)\s*(?:[^\n\/]*\/\s*)?(?:លេខកូដកក់|PNR)\s*:\s*([A-Za-z0-9-]+)/i)?.[1] ??
    "";
  const pnrDigits = rawPnr.replace(/^R-/i, "").trim();

  const rawPhoneLine =
    block.match(/(?:^|\n)\s*(?:[^\n\/]*\/\s*)?(?:លេខអតិថិជន|Phone)\s*:\s*([^\n]+)/i)?.[1] ?? "";
  const cleanedPhone = rawPhoneLine.trim().replace(/[^\d+]/g, "");

  const passengerName =
    block
      .match(/(?:^|\n)\s*(?:[^\n\/]*\/\s*)?(?:ឈ្មោះអ្នកដំណើរ|Passenger\s*Name)\s*:\s*([^\n]+)/i)?.[1]
      ?.trim() ?? "";
  const fromRaw =
    block
      .match(/(?:^|\n)\s*(?:[^\n\/]*\/\s*)?(?:ទីតាំងចេញដំណើរ|Source)\s*:\s*([^\n]+)/i)?.[1]
      ?.trim() ?? "";
  const toRaw =
    block
      .match(/(?:^|\n)\s*(?:[^\n\/]*\/\s*)?(?:ទិសដៅធ្វើដំណើរ|Destination)\s*:\s*([^\n]+)/i)?.[1]
      ?.trim() ?? "";
  const seatRaw =
    block
      .match(/(?:^|\n)\s*(?:[^\n\/]*\/\s*)?(?:លេខកៅអី|Seat\s*Numbers?)\s*:\s*([^\n]+)/i)?.[1]
      ?.trim() ?? "";
  const departureLine =
    block
      .match(/(?:^|\n)\s*(?:[^\n\/]*\/\s*)?(?:ថ្ងៃចេញដំណើរ|Departure)\s*:\s*([^\n]+)/i)?.[1]
      ?.trim() ?? "";
  const refNo =
    block
      .match(/(?:^|\n)\s*(?:[^\n\/]*\/\s*)?(?:លេខសំបុត្រ|Ref\.?\s*No\.?)\s*:\s*([A-Za-z0-9-]+)/i)?.[1]
      ?.trim() ?? "";

  if (!pnrDigits && !cleanedPhone) {
    return null;
  }

  const fromId = resolveBookMeBusLocationId(fromRaw);
  const toId = resolveBookMeBusLocationId(toRaw);
  const { bookmebusDate, isoDate } = parseBookMeBusDate(departureLine);
  const timePart = departureLine.match(/(\d{1,2}:\d{2}\s*(?:AM|PM))/i)?.[1] ?? "";
  const departureTime = normalizeDepartureTime(timePart);
  const seats = parseBookMeBusSeats(seatRaw);

  const warnings: string[] = [];
  if (!pnrDigits) {
    warnings.push("Missing PNR reservation number");
  }
  if (!cleanedPhone) {
    warnings.push("Missing client Phone number");
  }

  return {
    rawText: block,
    taskType: "edit_phone",
    ticketId: pnrDigits,
    passengerName,
    refNo,
    fromRaw,
    toRaw,
    fromId,
    toId,
    bookmebusDate,
    isoDate,
    departureTime,
    seats,
    byRaw: "redBus",
    agencyId: null,
    agencyName: "Redbus API",
    description: [passengerName, refNo ? `Ref: ${refNo}` : ""].filter(Boolean).join(" • "),
    phoneRaw: cleanedPhone,
    normalizedPhone: cleanedPhone,
    isForeignPhone: false,
    warnings,
  };
}

function parseSingleBookMeBusBlock(block: string): ParsedBookMeBusBooking | null {
  if (isRedBusPhoneText(block)) {
    return parseRedBusPhoneBlock(block);
  }
  const lines = block
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^-{6,}$/.test(l));

  if (lines.length === 0) return null;

  let ticketId = "";
  let direction = "";
  let departureRaw = "";
  let timeRaw = "";
  let seatRaw = "";
  let byRaw = "";
  let channelRaw = "";
  let telRaw = "";

  for (const line of lines) {
    const kv = line.match(/^([^:]+):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].trim().toLowerCase();
    const val = kv[2].trim();

    if (key === "ticket id") ticketId = val;
    else if (key === "direction") direction = val;
    else if (key === "departure") departureRaw = val;
    else if (key === "time") timeRaw = val;
    else if (key === "seat number" || key === "seats") seatRaw = val;
    else if (key === "channel") channelRaw = val;
    else if (key === "by") byRaw = val;
    else if (key === "tel" || key === "phone" || key === "mobile") telRaw = val;
  }

  if (!direction && !ticketId && !departureRaw && !seatRaw) {
    return null;
  }

  let fromRaw = "";
  let toRaw = "";
  if (direction) {
    const parts = direction.split(/\s*(?:-|->|→|\bto\b)\s*/i);
    if (parts.length >= 2) {
      fromRaw = parts[0].trim();
      toRaw = parts.slice(1).join(" - ").trim();
    }
  }

  const fromId = resolveBookMeBusLocationId(fromRaw);
  const toId = resolveBookMeBusLocationId(toRaw);
  const { bookmebusDate, isoDate } = parseBookMeBusDate(departureRaw);
  const departureTime = normalizeDepartureTime(timeRaw);
  const seats = parseBookMeBusSeats(seatRaw);

  const agency = resolveBookMeBusAgency(byRaw, telRaw, channelRaw);
  const agencyId = agency?.id ?? null;
  const agencyName = agency?.name ?? "";
  const descriptionPrefix = agency?.id === 8135 ? "WEB" : agencyName;
  const description = [descriptionPrefix, ticketId].filter(Boolean).join(" ").trim();

  const phoneInfo = classifyPhone(telRaw);
  const warnings: string[] = [];

  if (fromId === null) {
    warnings.push(fromRaw ? `Unrecognized origin: "${fromRaw}"` : "Missing origin city");
  }
  if (toId === null) {
    warnings.push(toRaw ? `Unrecognized destination: "${toRaw}"` : "Missing destination city");
  }
  if (!bookmebusDate) {
    warnings.push("Missing or invalid Departure date");
  }
  if (!departureTime) {
    warnings.push("Missing or invalid Time");
  }
  if (seats.length === 0) {
    warnings.push("No Seat Number found");
  }
  if (agencyId === null) {
    warnings.push(
      byRaw
        ? `Could not map "By: ${byRaw}" to a BookMeBus Agency — select Agency manually`
        : "Missing By: Agency"
    );
  }
  if (!telRaw) {
    warnings.push(`No Tel found — will default to ${BOOKMEBUS_FALLBACK_CAMBODIA_PHONE}`);
  }

  return {
    rawText: block,
    ticketId,
    fromRaw,
    toRaw,
    fromId,
    toId,
    bookmebusDate,
    isoDate,
    departureTime,
    seats,
    byRaw,
    agencyId,
    agencyName,
    description,
    phoneRaw: telRaw,
    normalizedPhone: phoneInfo.originalFormatted,
    isForeignPhone: telRaw ? phoneInfo.isForeign : false,
    warnings,
  };
}

/**
 * Parses one or more Kimseng notification texts into BookMeBus queue items.
 */
export function parseBookMeBusBookings(input: string): ParsedBookMeBusBooking[] {
  const blocks = splitBookMeBusBlocks(input);
  const parsed: ParsedBookMeBusBooking[] = [];
  for (const block of blocks) {
    const item = parseSingleBookMeBusBlock(block);
    if (item) {
      parsed.push(item);
    }
  }
  return parsed;
}
