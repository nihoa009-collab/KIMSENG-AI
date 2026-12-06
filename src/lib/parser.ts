import { resolveLocationId } from "@/constants/routes";
import type { ParsedTelegramBooking } from "@/types/booking";

/**
 * Normalizes a time token into zero-padded 12-hour format ("02:30 PM").
 */
export function normalizeDepartureTime(rawTime: string): string {
  const cleaned = rawTime.trim().replace(/\s+/g, " ").toUpperCase();
  if (!cleaned) return "";

  const amPmMatch = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
  if (amPmMatch) {
    const hour = Number.parseInt(amPmMatch[1], 10);
    const minute = amPmMatch[2];
    const period = amPmMatch[3].toUpperCase();
    if (hour >= 1 && hour <= 12) {
      return `${String(hour).padStart(2, "0")}:${minute} ${period}`;
    }
  }

  const h24Match = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (h24Match) {
    const hour24 = Number.parseInt(h24Match[1], 10);
    const minute = h24Match[2];
    if (hour24 >= 0 && hour24 <= 23) {
      const period = hour24 >= 12 ? "PM" : "AM";
      const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
      return `${String(hour12).padStart(2, "0")}:${minute} ${period}`;
    }
  }

  return cleaned;
}

const MONTH_MAP: Record<string, string> = {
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

/**
 * Parses a standalone date string such as "03/12/2026", "2026-12-03", or "03-Dec-2026"
 * into DD-MM-YYYY format expected by Kimseng Express.
 */
export function parseDateOnly(rawDate: string): string {
  const trimmed = rawDate.trim();
  if (!trimmed) return "";

  const ymdMatch = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymdMatch) {
    return `${ymdMatch[3].padStart(2, "0")}-${ymdMatch[2].padStart(2, "0")}-${ymdMatch[1]}`;
  }

  const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[1].padStart(2, "0")}-${dmyMatch[2].padStart(2, "0")}-${dmyMatch[3]}`;
  }

  const dMonYMatch = trimmed.match(/^(\d{1,2})[\s/-]([A-Za-z]{3,})[\s/-](\d{4})$/);
  if (dMonYMatch) {
    const mon = MONTH_MAP[dMonYMatch[2].slice(0, 3).toLowerCase()];
    if (mon) {
      return `${dMonYMatch[1].padStart(2, "0")}-${mon}-${dMonYMatch[3]}`;
    }
  }

  return "";
}

/**
 * Parses a departure string such as "2026/12/01, 02:30 PM" into DD-MM-YYYY and 12h time.
 */
export function parseDepartureField(raw: string): {
  kimsengDate: string;
  departureTime: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kimsengDate: "", departureTime: "" };
  }

  let kimsengDate = "";
  let timePart = "";

  // Match YYYY/MM/DD or YYYY-MM-DD first (4-digit year first is unambiguous)
  const ymdMatch = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[,\s]+(.*))?$/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const month = ymdMatch[2].padStart(2, "0");
    const day = ymdMatch[3].padStart(2, "0");
    kimsengDate = `${day}-${month}-${year}`;
    timePart = (ymdMatch[4] ?? "").trim();
  } else {
    // Match DD/MM/YYYY or DD-MM-YYYY
    const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[,\s]+(.*))?$/);
    if (dmyMatch) {
      const day = dmyMatch[1].padStart(2, "0");
      const month = dmyMatch[2].padStart(2, "0");
      const year = dmyMatch[3];
      kimsengDate = `${day}-${month}-${year}`;
      timePart = (dmyMatch[4] ?? "").trim();
    } else {
      const dMonYMatch = trimmed.match(/^(\d{1,2})[\s/-]([A-Za-z]{3,})[\s/-](\d{4})(?:[,\s]+(.*))?$/);
      if (dMonYMatch) {
        const mon = MONTH_MAP[dMonYMatch[2].slice(0, 3).toLowerCase()];
        if (mon) {
          kimsengDate = `${dMonYMatch[1].padStart(2, "0")}-${mon}-${dMonYMatch[3]}`;
          timePart = (dMonYMatch[4] ?? "").trim();
        }
      } else {
        const commaParts = trimmed.split(",");
        if (commaParts.length >= 2) {
          timePart = commaParts.slice(1).join(",").trim();
        }
      }
    }
  }

  return {
    kimsengDate,
    departureTime: normalizeDepartureTime(timePart),
  };
}

/**
 * Splits a multi-booking paste into individual booking blocks.
 */
function splitBookingBlocks(input: string): string[] {
  const normalized = input.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const headerMatches = [...normalized.matchAll(/---\s*\[NEW BOOKING FROM[^\]]*\]\s*---/gi)];
  if (headerMatches.length > 1) {
    const blocks: string[] = [];
    for (let i = 0; i < headerMatches.length; i++) {
      const start = headerMatches[i].index ?? 0;
      const end =
        i + 1 < headerMatches.length
          ? (headerMatches[i + 1].index ?? normalized.length)
          : normalized.length;
      const slice = normalized.slice(start, end).trim();
      if (slice) blocks.push(slice);
    }
    return blocks;
  }

  const reservationMatches = [...normalized.matchAll(/(?:^|\n)\s*Reservation No\.?/gi)];
  if (reservationMatches.length > 1) {
    const blocks: string[] = [];
    for (let i = 0; i < reservationMatches.length; i++) {
      const start = reservationMatches[i].index ?? 0;
      const end =
        i + 1 < reservationMatches.length
          ? (reservationMatches[i + 1].index ?? normalized.length)
          : normalized.length;
      const slice = normalized.slice(start, end).trim();
      if (slice) blocks.push(slice);
    }
    return blocks;
  }

  const dividerBlocks = normalized
    .split(/\n-{8,}\s*(?:\n|$)/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0 && (/</.test(chunk) || /\bto\b/i.test(chunk)));

  return dividerBlocks.length > 0 ? dividerBlocks : [normalized];
}

/**
 * Extracts seat labels (e.g. "VIP VAN (8)" -> "8") from BookMeBus Reservation Detail tables.
 */
function extractSeatsFromSeatTable(lines: string[]): string[] {
  const seats: string[] = [];
  const headerIdx = lines.findIndex(
    (line) => /\bSeat\s*label\b/i.test(line) || /^Seat\(s\)$/i.test(line)
  );
  if (headerIdx === -1) return seats;

  let seatLabelColIdx = -1;
  for (let i = headerIdx; i < lines.length; i++) {
    const line = lines[i];
    if (/\bSeat\s*label\b/i.test(line) && line.includes("\t")) {
      const cols = line.split("\t").map((c) => c.trim().toLowerCase());
      seatLabelColIdx = cols.findIndex((c) => c === "seat label" || c.includes("seat label"));
      continue;
    }

    if (/^Seat\(s\)$/i.test(line) || /\bSeat\s*label\b/i.test(line)) {
      continue;
    }

    if (seatLabelColIdx >= 0 && line.includes("\t")) {
      const cells = line.split("\t").map((c) => c.trim());
      const cell = cells[seatLabelColIdx] ?? "";
      if (cell) {
        const parenMatch = cell.match(/\(([A-Za-z0-9]{1,6})\)\s*$/);
        if (parenMatch) {
          seats.push(parenMatch[1]);
        } else if (/^[A-Za-z0-9]{1,6}$/.test(cell)) {
          seats.push(cell);
        }
        continue;
      }
    }

    const vehicleMatches = [
      ...line.matchAll(
        /(?:vip\s*van|minivan|van|bus|alphard|suv|ferry|boat|seat)[^()\n]*\(([A-Za-z0-9]{1,6})\)/gi
      ),
    ];
    if (vehicleMatches.length > 0) {
      for (const m of vehicleMatches) {
        seats.push(m[1]);
      }
      continue;
    }

    const genericParenMatches = [...line.matchAll(/\(([A-Za-z0-9]{1,4})\)/g)];
    if (genericParenMatches.length > 0) {
      for (const m of genericParenMatches) {
        seats.push(m[1]);
      }
    }
  }

  return seats;
}

function parseSingleBookingBlock(block: string): ParsedTelegramBooking | null {
  const lines = block
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^-{8,}$/.test(l));

  if (lines.length === 0) return null;

  let routeLine = "";
  let departureRaw = "";
  let departureDateRaw = "";
  let departureTimeRaw = "";
  let seatNumberRaw = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Telegram angle-bracket tags
    const tagMatch = line.match(/^\s*<([^>]+)>\s*(.*)$/);
    if (tagMatch) {
      const key = tagMatch[1].trim().toLowerCase();
      const value = tagMatch[2].trim();
      if (key === "departure") {
        departureRaw = value;
      } else if (key === "seat number" || key === "seat") {
        seatNumberRaw = value;
      }
      continue;
    }

    // BookMeBus Reservation Detail label/value pairs (inline "Label: value" or next-line)
    const labelInlineMatch = line.match(
      /^(Direction|Departure\s*date|Departure\s*time|Departure)\s*:\s*(.+)$/i
    );
    if (labelInlineMatch) {
      const key = labelInlineMatch[1].replace(/\s+/g, " ").toLowerCase();
      const value = labelInlineMatch[2].trim();
      if (key === "direction" && !routeLine) routeLine = value;
      else if (key === "departure date" && !departureDateRaw) departureDateRaw = value;
      else if (key === "departure time" && !departureTimeRaw) departureTimeRaw = value;
      else if (key === "departure" && !departureRaw) departureRaw = value;
      continue;
    }

    const lower = line.toLowerCase();
    const nextLine = i + 1 < lines.length ? lines[i + 1] : "";
    if (lower === "direction" && nextLine) {
      if (!routeLine) routeLine = nextLine;
      i++;
      continue;
    }
    if (lower === "departure date" && nextLine) {
      if (!departureDateRaw) departureDateRaw = nextLine;
      i++;
      continue;
    }
    if (lower === "departure time" && nextLine) {
      if (!departureTimeRaw) departureTimeRaw = nextLine;
      i++;
      continue;
    }
    if (lower === "departure" && nextLine) {
      if (!departureRaw) departureRaw = nextLine;
      i++;
      continue;
    }

    // Telegram route line (e.g., "Phnom Penh to Kampot")
    if (
      !routeLine &&
      !line.startsWith("<") &&
      !line.startsWith("---") &&
      /\s+to\s+/i.test(line)
    ) {
      routeLine = line;
    }
  }

  const tableSeats = extractSeatsFromSeatTable(lines);

  if (
    !routeLine &&
    !departureRaw &&
    !departureDateRaw &&
    !departureTimeRaw &&
    !seatNumberRaw &&
    tableSeats.length === 0
  ) {
    return null;
  }

  let fromRaw = "";
  let toRaw = "";
  if (routeLine) {
    const routeParts = /\s+to\s+/i.test(routeLine)
      ? routeLine.split(/\s+to\s+/i)
      : routeLine.split(/\s*-\s*/);
    if (routeParts.length >= 2) {
      fromRaw = routeParts[0].trim();
      toRaw = routeParts.slice(1).join(" - ").trim();
    }
  }

  const fromId = resolveLocationId(fromRaw);
  const toId = resolveLocationId(toRaw);

  let kimsengDate = "";
  let departureTime = "";
  if (departureRaw) {
    const parsedDep = parseDepartureField(departureRaw);
    kimsengDate = parsedDep.kimsengDate;
    departureTime = parsedDep.departureTime;
  }
  if (!kimsengDate && departureDateRaw) {
    kimsengDate = parseDateOnly(departureDateRaw);
  }
  if (!departureTime && departureTimeRaw) {
    departureTime = normalizeDepartureTime(departureTimeRaw);
  }

  const seats =
    seatNumberRaw.length > 0
      ? seatNumberRaw
          .split(/[,\s]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0)
      : tableSeats;

  const warnings: string[] = [];
  if (fromId === null) {
    warnings.push(fromRaw ? `Unrecognized origin: "${fromRaw}"` : "Missing origin city");
  }
  if (toId === null) {
    warnings.push(toRaw ? `Unrecognized destination: "${toRaw}"` : "Missing destination city");
  }
  if (!kimsengDate) {
    warnings.push("Missing or invalid departure date");
  }
  if (!departureTime) {
    warnings.push("Missing or invalid departure time");
  }
  if (seats.length === 0) {
    warnings.push("No seat numbers found");
  }

  return {
    rawText: block,
    fromRaw,
    toRaw,
    fromId,
    toId,
    kimsengDate,
    departureTime,
    seats,
    warnings,
  };
}

/**
 * Parses one or more Telegram booking messages extracting only Route, Date, Departure Time, and Seats.
 */
export function parseTelegramBookings(input: string): ParsedTelegramBooking[] {
  const blocks = splitBookingBlocks(input);
  const parsed: ParsedTelegramBooking[] = [];

  for (const block of blocks) {
    const item = parseSingleBookingBlock(block);
    if (item) {
      parsed.push(item);
    }
  }

  return parsed;
}
