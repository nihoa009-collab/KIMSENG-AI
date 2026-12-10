export interface DriverPrintExtractionInput {
  primaryPhone?: string;
  secondaryPhone?: string;
  description?: string;
  pickupAddress?: string;
  pickupNote?: string;
}

export interface DriverPrintExtractionResult {
  phones: string[];
  phoneDisplay: string;
  detectedLocation: string;
  cleanedDescription: string;
  rawDescription: string;
  pickupAddress: string;
  pickupNote: string;
}

export interface BookMeBusPrintData {
  obfuscatedId: string;
  reservationNo: string;
  direction: string;
  departure: string;
  status: string;
  seats: string[];
  receiptMainHtml: string;
  extraction: DriverPrintExtractionResult;
}

const PLACEHOLDER_RE = /^(?:[-_\s]+|n\/a|none|null|undefined)$/i;

const LINKED_WAIT_TOKEN_RE =
  /[\u1780-\u17FF\u200B-\u200D]*(?:ចង់ចាំ|ចាំ|ឡើងនៅ)[^\s()[\]{}<>"']+/g;

const BARE_WAIT_MARKER_ONLY_RE = /^(?:ចង់ចាំ|ចាំ|ឡើងនៅ)+$/;

export function cleanPlaceholderValue(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!trimmed || PLACEHOLDER_RE.test(trimmed)) return "";
  return trimmed;
}

/**
 * Formats Cambodian phone numbers into spaced 3-3-3 / 3-3-4 groups for fast driver reading.
 */
export function formatDriverPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const hadPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D+/g, "");
  if (!digits) return "";

  let local = "";
  if (digits.startsWith("8550") && digits.length >= 12) {
    local = digits.slice(3);
  } else if (digits.startsWith("855") && digits.length >= 11 && digits.length <= 13) {
    local = `0${digits.slice(3)}`;
  } else if (digits.startsWith("0") && digits.length >= 9 && digits.length <= 10) {
    local = digits;
  }

  if (local) {
    if (local.length === 9) {
      return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
    }
    if (local.length === 10) {
      return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
    }
    return local;
  }

  return hadPlus ? `+${digits}` : digits;
}

/**
 * Extracts Cambodian mobile phone numbers embedded inside free-form description or pickup notes.
 */
export function extractPhonesFromText(text: string): string[] {
  if (!text) return [];
  const pattern =
    /(?<![A-Za-z0-9៛$/.])(?:(?:\+?855[\s.-]?0?)|0)(?:[136789]\d(?:[\s.-]?\d){6,7})(?![\d/rR៛])/g;
  const matches = text.match(pattern) ?? [];
  const seen = new Set<string>();
  const results: string[] = [];

  for (const m of matches) {
    const formatted = formatDriverPhone(m);
    if (!formatted) continue;
    const key = formatted.replace(/\s+/g, "");
    if (!seen.has(key)) {
      seen.add(key);
      results.push(formatted);
    }
  }
  return results;
}

/**
 * Removes accounting, agency-code, schedule-repeat, and call-status noise from a BookMeBus description.
 */
export function stripDescriptionNoise(rawText: string): string {
  if (!rawText) return "";

  let text = rawText.replace(/\r\n/g, "\n");

  // Remove embedded phone numbers so they stay in the dedicated phone line
  text = text.replace(
    /(?<![A-Za-z0-9៛$/.])(?:(?:\+?855[\s.-]?0?)|0)(?:[136789]\d(?:[\s.-]?\d){6,7})(?![\d/rR៛])/g,
    " "
  );

  // Remove bracketed payment tags like [ ABA 05/12 ]
  text = text.replace(/\[\s*(?:ABA|ACL|ACLEDA|WING|KHQR|BANK)[^\]]*\]/gi, " ");

  // Remove inline ABA/bank payment blocks (up to PAID/date/end of line)
  text = text.replace(/\bABA\b[^\n\u1780-\u17FF]*/gi, " ");

  // Remove paid-by, check, and currency noise
  text = text.replace(/\bpaid\s+by\s+[^\n(\u1780-\u17FF]+/gi, " ");
  text = text.replace(/\(\s*check\s*\)/gi, " ");
  text = text.replace(/[៛$]\s*[\d,.]+/g, " ");
  text = text.replace(/\b\d{4,7}\s*r\b/gi, " ");
  text = text.replace(/\bPAID\s*(?:\d{1,2}\/\d{1,2})?\b/gi, " ");

  // Remove agency/ticket codes
  text = text.replace(/\b(?:SUNWAY|SIMA)\s*(?:Ticket\s*ID\s*:?\s*)?KS\d+\b/gi, " ");
  text = text.replace(/\bONEDERZ\s*(?:PP|KAMPOT)?\b/gi, " ");
  text = text.replace(/\bCODE\s*\d+\b/gi, " ");

  // Remove round-trip schedule tokens like "pp-kp 5/12 2:00pm(1,2,8)"
  text = text.replace(
    /\b(?:pp|pnh|kp|sr|mk)\s*-\s*(?:pp|pnh|kp|sr|mk)\s+\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}\s*(?:am|pm)\s*\([^)]*\)/gi,
    " "
  );

  // Remove office call-status labels
  text = text.replace(/(?:ខលរួច|ខលមិនលើក|ខលមិនចូល|មកដល់)/g, " ");

  // Clean dangling separators on each line
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/^[\s\-–—:,.;/]+|[\s\-–—:,.;/]+$/g, "")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter(Boolean)
    .join("\n");
}

export function extractLinkedWaitLocations(text: string): string[] {
  if (!text) return [];
  const rawMatches = text.match(LINKED_WAIT_TOKEN_RE) ?? [];
  const seen = new Set<string>();
  const results: string[] = [];

  for (const raw of rawMatches) {
    const cleaned = raw
      .replace(/^[,.;:!?/\\\-–—]+|[,.;:!?/\\\-–—]+$/g, "")
      .replace(/[\u200B-\u200D\uFEFF]+$/g, "")
      .trim();
    if (!cleaned || BARE_WAIT_MARKER_ONLY_RE.test(cleaned)) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      results.push(cleaned);
    }
  }

  return results;
}

/**
 * Extracts driver-readable phone number(s) and Khmer wait location from BookMeBus reservation fields.
 */
export function extractDriverPrintInfo(
  input: DriverPrintExtractionInput
): DriverPrintExtractionResult {
  const primary = cleanPlaceholderValue(input.primaryPhone);
  const secondary = cleanPlaceholderValue(input.secondaryPhone);
  const rawDescription = cleanPlaceholderValue(
    (input.description ?? "").replace(/\r\n/g, "\n")
  );
  const pickupAddress = cleanPlaceholderValue(input.pickupAddress);
  const pickupNote = cleanPlaceholderValue(input.pickupNote);

  // Preserve newlines in rawDescription while trimming per line
  const normalizedRawDescription = (input.description ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !PLACEHOLDER_RE.test(l))
    .join("\n");

  const phoneCandidates = [
    ...(primary ? [formatDriverPhone(primary)] : []),
    ...(secondary ? [formatDriverPhone(secondary)] : []),
    ...extractPhonesFromText(`${normalizedRawDescription}\n${pickupNote}`),
  ];

  const phones: string[] = [];
  const seenPhones = new Set<string>();
  for (const p of phoneCandidates) {
    if (!p) continue;
    const key = p.replace(/\s+/g, "");
    if (!seenPhones.has(key)) {
      seenPhones.add(key);
      phones.push(p);
    }
  }

  const cleanedDescription = stripDescriptionNoise(normalizedRawDescription);
  let detectedTokens = extractLinkedWaitLocations(cleanedDescription);
  if (detectedTokens.length === 0 && pickupNote) {
    detectedTokens = extractLinkedWaitLocations(stripDescriptionNoise(pickupNote));
  }
  if (detectedTokens.length === 0 && pickupAddress) {
    detectedTokens = extractLinkedWaitLocations(stripDescriptionNoise(pickupAddress));
  }
  const detectedLocation = detectedTokens.join("\n");

  return {
    phones,
    phoneDisplay: phones.join(" / "),
    detectedLocation,
    cleanedDescription,
    rawDescription: normalizedRawDescription || rawDescription,
    pickupAddress,
    pickupNote,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface DriverBoxRenderOptions {
  phoneText: string;
  locationText: string;
  fontSizePx?: number;
  hideQrCode?: boolean;
  compactTop?: boolean;
}

/**
 * Builds the bold bordered table row inserted directly above "Thank you!" on the 80mm receipt.
 */
export function buildDriverBoxRowHtml({
  phoneText,
  locationText,
  fontSizePx = 16,
}: DriverBoxRenderOptions): string {
  const cleanPhone = phoneText.trim();
  const cleanLocation = locationText.trim();
  if (!cleanPhone && !cleanLocation) return "";

  const size = Number.isFinite(fontSizePx) ? Math.min(28, Math.max(14, fontSizePx)) : 16;
  const phoneHtml = cleanPhone
    ? `<div class="ks-driver-phone" style="font-size:${size}px;font-weight:800;line-height:1.25;letter-spacing:0.3px;color:#000;word-break:break-word;">${escapeHtml(
        cleanPhone
      )}</div>`
    : "";
  const locationHtml = cleanLocation
    ? `<div class="ks-driver-location" style="font-family:'Khmer OS Battambang','Noto Sans Khmer','Khmer',Arial,sans-serif;font-size:${size}px;font-weight:700;line-height:1.45;color:#000;white-space:pre-wrap;word-break:break-word;${
        cleanPhone ? "margin-top:4px;padding-top:4px;border-top:1px dashed #000;" : ""
      }">${escapeHtml(cleanLocation)}</div>`
    : "";

  return `<tr class="ks-driver-print-row"><td colspan="5" class="ks-driver-cell" style="padding:6px 0 !important;"><div class="ks-driver-box" style="border:2px solid #000;border-radius:4px;padding:7px 6px;text-align:center;background:#fff;">${phoneHtml}${locationHtml}</div></td></tr>`;
}

/**
 * Strips any QR code graphic (every <img> after the first top logo, plus <canvas> and <svg>)
 * and cleans up empty QR wrapper rows/containers to save 80mm thermal paper.
 */
export function stripQrCodeFromReceiptHtml(receiptHtml: string): string {
  let html = receiptHtml;

  // 1. Keep only the first <img> (the top company logo); strip all subsequent <img> tags
  let imgCount = 0;
  html = html.replace(/(?:<br\s*\/?>\s*)*<img\b[^>]*>(?:\s*<br\s*\/?>)*/gi, (match) => {
    imgCount += 1;
    if (imgCount === 1) {
      return match;
    }
    return "";
  });

  // 2. Strip any <canvas> or <svg> elements (used by JS/inline QR generators)
  html = html.replace(/(?:<br\s*\/?>\s*)*<canvas\b[^>]*>[\s\S]*?<\/canvas>(?:\s*<br\s*\/?>)*/gi, "");
  html = html.replace(/(?:<br\s*\/?>\s*)*<svg\b[^>]*>[\s\S]*?<\/svg>(?:\s*<br\s*\/?>)*/gi, "");

  // 3. Remove any now-empty wrapper elements (preserving rows with text like "Thank you!")
  html = html.replace(
    /<(?:p|div|center|span|a)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/(?:p|div|center|span|a)>/gi,
    ""
  );
  html = html.replace(
    /<tr\b[^>]*>(?:\s*<td\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/td>\s*)+<\/tr>/gi,
    (trHtml) => (/logo|<img\b/i.test(trHtml) ? trHtml : "")
  );

  return html;
}

/**
 * Removes empty leading spacer rows and <br> tags before the receipt logo to compact top whitespace.
 */
export function compactTopReceiptHtml(receiptHtml: string): string {
  let html = receiptHtml;

  html = html.replace(
    /(<(?:table|tbody)\b[^>]*>\s*)(?:<tr\b[^>]*>(?:\s*<td\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/td>\s*)+<\/tr>\s*)+/gi,
    "$1"
  );

  html = html.replace(
    /(?:<br\s*\/?>\s*)+(?=<img\b(?![^>]*(?:reservation_qr_codes|qr[_-]?code))[^>]*>)/gi,
    ""
  );

  return html;
}

/**
 * Injects the Driver Box row into the BookMeBus receipt HTML immediately before the "Thank you!" row,
 * while removing the QR code and compacting top margin/whitespace above the logo.
 */
export function injectDriverBoxIntoReceiptHtml(
  receiptHtml: string,
  options: DriverBoxRenderOptions
): string {
  let html = receiptHtml;
  if (options.hideQrCode !== false) {
    html = stripQrCodeFromReceiptHtml(html);
  }
  if (options.compactTop !== false) {
    html = compactTopReceiptHtml(html);
  }

  const rowHtml = buildDriverBoxRowHtml(options);
  if (!rowHtml) return html;

  // Match the <tr> containing "Thank you", Khmer "សូមអរគុណ", or QR code image
  const thankYouTrRegex =
    /<tr\b[^>]*>(?:(?!<\/tr>)[\s\S])*?(?:Thank\s*you|សូមអរគុណ|reservation_qr_codes|qr_code)[\s\S]*?<\/tr>/i;
  if (thankYouTrRegex.test(html)) {
    return html.replace(thankYouTrRegex, (match) => `${rowHtml}\n${match}`);
  }

  const lastTableClose = html.lastIndexOf("</table>");
  if (lastTableClose !== -1) {
    return (
      html.slice(0, lastTableClose) +
      rowHtml +
      "\n" +
      html.slice(lastTableClose)
    );
  }

  return `${html}\n${rowHtml}`;
}
