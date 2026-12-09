import { resolveBookMeBusAgency } from "@/constants/bookmebus";

export type DetectedPortal = "kimseng" | "bookmebus";
export type DetectedFormat =
  | "kimseng_telegram"
  | "kimseng_reservation"
  | "bookmebus_ticket"
  | "bookmebus_redbus_phone";

export interface DetectedInputChunk {
  portal: DetectedPortal;
  format: DetectedFormat;
  agencyHint?: string;
  text: string;
}

export interface DetectedInputSummary {
  chunks: DetectedInputChunk[];
  kimsengChunks: DetectedInputChunk[];
  bookmebusChunks: DetectedInputChunk[];
}

function advancePastLeadingNewline(source: string, index: number): number {
  let pos = index;
  while (pos < source.length && source[pos] === "\n") {
    pos++;
  }
  return pos;
}

function splitUnifiedInputBlocks(rawText: string): string[] {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const rawAnchors: number[] = [];

  for (const m of normalized.matchAll(/---\s*\[NEW BOOKING FROM[^\]]*\]\s*---/gi)) {
    if (typeof m.index === "number") {
      rawAnchors.push(m.index);
    }
  }

  for (const m of normalized.matchAll(/(?:^|\n)\s*Reservation No\.?/gi)) {
    if (typeof m.index === "number") {
      rawAnchors.push(advancePastLeadingNewline(normalized, m.index));
    }
  }

  const redBusHeaderAnchors: number[] = [];
  for (const m of normalized.matchAll(
    /(?:^|\n)\s*✅?\s*(?:សំបុត្រថ្មី\s*redBus|New\s+Ticket\s+Booked\s+on\s+redBus)/gi
  )) {
    if (typeof m.index === "number") {
      const start = advancePastLeadingNewline(normalized, m.index);
      redBusHeaderAnchors.push(start);
      rawAnchors.push(start);
    }
  }

  for (const m of normalized.matchAll(
    /(?:^|\n)\s*(?:ព័ត៌មានលម្អិត\s*\/\s*Trip\s*Details|ឈ្មោះអ្នកដំណើរ\s*\/\s*Passenger\s*Name)\s*:/gi
  )) {
    if (typeof m.index !== "number") continue;
    const start = advancePastLeadingNewline(normalized, m.index);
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

  const txAnchors: number[] = [];
  for (const m of normalized.matchAll(/(?:^|\n)\s*Transaction ID\s*:/gi)) {
    if (typeof m.index === "number") {
      const start = advancePastLeadingNewline(normalized, m.index);
      txAnchors.push(start);
      rawAnchors.push(start);
    }
  }

  for (const m of normalized.matchAll(/(?:^|\n)\s*Ticket ID\s*:/gi)) {
    if (typeof m.index !== "number") continue;
    const start = advancePastLeadingNewline(normalized, m.index);

    // A Ticket ID right after a Transaction ID (with only whitespace or ---- dividers) belongs to the same block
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

  const anchors = Array.from(new Set(rawAnchors)).sort((a, b) => a - b);

  if (anchors.length > 1) {
    const blocks: string[] = [];
    if (anchors[0] > 0) {
      const prefix = normalized.slice(0, anchors[0]).trim();
      if (prefix && classifySingleChunk(prefix)) {
        blocks.push(prefix);
      }
    }
    for (let i = 0; i < anchors.length; i++) {
      const start = anchors[i];
      const end = i + 1 < anchors.length ? anchors[i + 1] : normalized.length;
      const slice = normalized.slice(start, end).trim();
      if (slice) blocks.push(slice);
    }
    return blocks;
  }

  // Single Transaction ID + Ticket ID ticket contains a `----` divider internally; never split it on dashes
  const isSingleBookMeBusPair =
    /(?:^|\n)\s*Transaction ID\s*:/i.test(normalized) &&
    /(?:^|\n)\s*Ticket ID\s*:/i.test(normalized);
  if (isSingleBookMeBusPair) {
    return [normalized];
  }

  const dividerBlocks = normalized
    .split(/\n-{8,}\s*(?:\n|$)/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0 && classifySingleChunk(chunk) !== null);

  return dividerBlocks.length > 0 ? dividerBlocks : [normalized];
}

function classifySingleChunk(chunk: string): DetectedInputChunk | null {
  const isRedBusPhone =
    (/redBus/i.test(chunk) && (/\bPNR\s*:/i.test(chunk) || /លេខកូដកក់/i.test(chunk))) ||
    (/\bPNR\s*:/i.test(chunk) && (/\bPhone\s*:/i.test(chunk) || /លេខអតិថិជន/i.test(chunk)));

  if (isRedBusPhone) {
    return {
      portal: "bookmebus",
      format: "bookmebus_redbus_phone",
      agencyHint: "redBus Phone Update",
      text: chunk,
    };
  }

  const isBookMeBus =
    /(?:^|\n)\s*Ticket ID\s*:/i.test(chunk) ||
    /(?:^|\n)\s*Transaction ID\s*:/i.test(chunk) ||
    /(?:^|\n)\s*Channel\s*:\s*(?:API Integration|Agency|Kimseng\s*-\s*WEB)/i.test(chunk) ||
    (/(?:^|\n)\s*By\s*:\s*.+/i.test(chunk) &&
      /(?:^|\n)\s*(?:Direction|Departure|Seat Number|Tel)\s*:/i.test(chunk));

  if (isBookMeBus) {
    const channelRaw = chunk.match(/(?:^|\n)\s*Channel\s*:\s*([^\n]+)/i)?.[1]?.trim() ?? "";
    const byRaw = chunk.match(/(?:^|\n)\s*By\s*:\s*([^\n]+)/i)?.[1]?.trim() ?? "";
    const telRaw =
      chunk.match(/(?:^|\n)\s*(?:Tel|Phone|Mobile)\s*:\s*([^\n]+)/i)?.[1]?.trim() ?? "";
    const agency = resolveBookMeBusAgency(byRaw, telRaw, channelRaw);
    return {
      portal: "bookmebus",
      format: "bookmebus_ticket",
      agencyHint: agency?.name,
      text: chunk,
    };
  }

  const isReservation =
    /(?:^|\n)\s*Reservation No\.?/i.test(chunk) ||
    /(?:^|\n)\s*Departure\s*date\b/i.test(chunk) ||
    /(?:^|\n)\s*Seat\(s\)\b/i.test(chunk) ||
    /\bSeat\s*label\b/i.test(chunk);

  if (isReservation) {
    return {
      portal: "kimseng",
      format: "kimseng_reservation",
      text: chunk,
    };
  }

  const isTelegram =
    /---\s*\[NEW BOOKING FROM/i.test(chunk) ||
    /<(?:Order Number|Departure|Seat Number|Seat|Vehicle Type|Name|Phone)>/i.test(chunk) ||
    /^\s*[A-Za-z][A-Za-z\s()]+\s+to\s+[A-Za-z][A-Za-z\s()]+$/im.test(chunk);

  if (isTelegram) {
    return {
      portal: "kimseng",
      format: "kimseng_telegram",
      text: chunk,
    };
  }

  return null;
}

/**
 * Splits a raw paste into individual booking blocks and classifies each one to Kimseng Express or BookMeBus.
 */
export function detectInputSummary(rawText: string): DetectedInputSummary {
  const rawBlocks = splitUnifiedInputBlocks(rawText);
  const chunks: DetectedInputChunk[] = [];
  const kimsengChunks: DetectedInputChunk[] = [];
  const bookmebusChunks: DetectedInputChunk[] = [];

  for (const block of rawBlocks) {
    const classified = classifySingleChunk(block);
    if (!classified) continue;
    chunks.push(classified);
    if (classified.portal === "kimseng") {
      kimsengChunks.push(classified);
    } else {
      bookmebusChunks.push(classified);
    }
  }

  return { chunks, kimsengChunks, bookmebusChunks };
}
