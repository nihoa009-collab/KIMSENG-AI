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

const KHMER_CHAR_RE = /[\u1780-\u17FF]/;

const KHMER_LOCATION_WORD_RE =
  /(?:ចាំ|មុខ|ហួស|ក្បែរ|ក្រោម|ជិត|ស្ពាន|ផ្លូវ|ផ្សារ|ស្តុប|សាខា|រង្វង់មូល|តេឡា|កាល់តិច|សាលា|វត្ត|ពេទ្យ|ធនាគារ|បុរី|អង់តែន|កំពង់ផែ|ភូមិ|ឃុំ|ស្រុក|ខណ្ឌ|សង្កាត់|តា)/;

const KHMER_OR_PICKUP_MARKER_RE =
  /(?:ចាំ|មុខ|ហួស|ក្បែរ|ក្រោម|ជិត|សាខា|ទម្លាក់|ចុះ|ឡើង|សុំ[ឲអ]្យតៃកុង|\bpick\s*up\b)/i;

const GENERIC_CITY_ONLY_RE =
  /^(?:phnom\s*penh|pnh|pp|kampot|kompot|kp|siem\s*reap|sr|kep|mondulkiri|mk|kampong\s*cham|kampong\s*thom)$/i;

const KHMER_DRIVER_CALL_RE = /សុំ[ឲអ]្យតៃកុង[^\n\r\][]+/g;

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

function finalizeLocationSegment(raw: string): string {
  return raw
    .replace(/^[\s\-–—:,.;/()]+|[\s\-–—:,.;/()]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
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
  let detectedLocation = "";

  // Priority 1: Parenthesized Khmer wait location (e.g., "( ចាំច្រមុះជ្រូកស្ទឹងមានជ័យ )")
  if (cleanedDescription) {
    const parenMatches = [...cleanedDescription.matchAll(/\(([^()]+)\)/g)]
      .map((m) => finalizeLocationSegment(m[1]))
      .filter((seg) => seg && KHMER_LOCATION_WORD_RE.test(seg));

    if (parenMatches.length > 0) {
      const driverCalls = (cleanedDescription.match(KHMER_DRIVER_CALL_RE) ?? [])
        .map((s) => finalizeLocationSegment(s))
        .filter((s) => s && !parenMatches.some((p) => p.includes(s)));
      detectedLocation = [...parenMatches, ...driverCalls].join("\n");
    }
  }

  // Priority 2: Lines/clauses with Khmer wait or pickup markers
  if (!detectedLocation && cleanedDescription) {
    const markerLines = cleanedDescription
      .split("\n")
      .map((l) => finalizeLocationSegment(l))
      .filter((l) => l && KHMER_OR_PICKUP_MARKER_RE.test(l));
    if (markerLines.length > 0) {
      detectedLocation = markerLines.join("\n");
    }
  }

  // Priority 3: Specific pickup address (ignoring generic city-only values) or pickup note
  if (!detectedLocation) {
    const specificAddr =
      pickupAddress && !GENERIC_CITY_ONLY_RE.test(pickupAddress) ? pickupAddress : "";
    const pickupParts = [specificAddr, pickupNote].filter(Boolean);
    if (pickupParts.length > 0) {
      detectedLocation = pickupParts.join(" — ");
    }
  }

  // Priority 4: Fallback to any remaining Khmer or substantial cleaned text
  if (!detectedLocation && cleanedDescription) {
    const meaningfulLines = cleanedDescription
      .split("\n")
      .map((l) => finalizeLocationSegment(l))
      .filter((l) => {
        if (!l) return false;
        if (KHMER_CHAR_RE.test(l)) return true;
        return l.replace(/[^A-Za-z0-9]/g, "").length >= 3;
      });
    if (meaningfulLines.length > 0) {
      detectedLocation = meaningfulLines.join("\n");
    }
  }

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
 * Builds the inner bold bordered Driver Box HTML (phone + Khmer wait location).
 */
function buildDriverBoxInnerHtml({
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

  return `<div class="ks-driver-box" style="border:2px solid #000;border-radius:4px;padding:4px 5px;margin:0;text-align:center;background:#fff;">${phoneHtml}${locationHtml}</div>`;
}

/**
 * Builds the bold bordered table row inserted at the top of the 80mm receipt above the logo.
 */
export function buildDriverBoxRowHtml(options: DriverBoxRenderOptions): string {
  const boxHtml = buildDriverBoxInnerHtml(options);
  if (!boxHtml) return "";
  return `<tr class="ks-driver-print-row"><td colspan="5" class="ks-driver-cell" style="padding:0 0 3px 0 !important;">${boxHtml}</td></tr>`;
}

/**
 * Builds a block wrapper for the Driver Box when the receipt logo sits outside a table row.
 */
export function buildDriverBoxTopBlockHtml(options: DriverBoxRenderOptions): string {
  const boxHtml = buildDriverBoxInnerHtml(options);
  if (!boxHtml) return "";
  return `<div class="ks-driver-print-top" style="padding:0 0 3px 0 !important;margin:0;">${boxHtml}</div>`;
}

/**
 * Strips the reservation QR code row/image from BookMeBus receipt HTML to save 80mm thermal paper.
 */
export function stripQrCodeFromReceiptHtml(receiptHtml: string): string {
  let html = receiptHtml;

  // Remove standalone <tr> rows that only wrap the QR code
  html = html.replace(
    /<tr\b[^>]*>(?:(?!<\/tr>)[\s\S])*?(?:reservation_qr_codes|qr[_-]?code)[\s\S]*?<\/tr>/gi,
    (rowHtml) => {
      const textOnly = rowHtml
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (/Thank\s*you|សូមអរគុណ|Reservation|Seat|Amount/i.test(textOnly)) {
        return rowHtml.replace(
          /(?:<br\s*\/?>\s*)*<img\b[^>]*(?:reservation_qr_codes|qr[_-]?code)[^>]*>(?:\s*<br\s*\/?>)*/gi,
          ""
        );
      }
      return "";
    }
  );

  // Remove any remaining QR <img> or empty wrapper around it
  html = html.replace(
    /<(?:p|div)\b[^>]*>\s*(?:<br\s*\/?>\s*)*<img\b[^>]*(?:reservation_qr_codes|qr[_-]?code)[^>]*>\s*(?:<br\s*\/?>\s*)*<\/(?:p|div)>/gi,
    ""
  );
  html = html.replace(
    /(?:<br\s*\/?>\s*)*<img\b[^>]*(?:reservation_qr_codes|qr[_-]?code)[^>]*>(?:\s*<br\s*\/?>)*/gi,
    ""
  );

  return html;
}

/**
 * Removes empty leading spacer rows and <br> tags before the receipt logo to compact top whitespace.
 */
export function compactTopReceiptHtml(receiptHtml: string): string {
  let html = receiptHtml;

  // Strip empty leading spacer <tr> rows right after <table> or <tbody>
  html = html.replace(
    /(<(?:table|tbody)\b[^>]*>\s*)(?:<tr\b[^>]*>(?:\s*<td\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/td>\s*)+<\/tr>\s*)+/gi,
    "$1"
  );

  // Strip leading <br> tags directly before the top logo image
  html = html.replace(
    /(?:<br\s*\/?>\s*)+(?=<img\b(?![^>]*(?:reservation_qr_codes|qr[_-]?code))[^>]*>)/gi,
    ""
  );

  return html;
}

/**
 * Injects the Driver Box into the BookMeBus receipt HTML at the top, directly above the logo.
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
  const blockHtml = buildDriverBoxTopBlockHtml(options);
  if (!rowHtml || !blockHtml) return html;

  // 1. Prefer inserting a table row directly above the <tr> containing the company logo (excluding QR codes)
  const logoTrRegex =
    /<tr\b[^>]*>(?:(?!<\/tr>)[\s\S])*?(?:logo-gray|<img\b(?![^>]*(?:reservation_qr_codes|qr_code))[^>]*>)[\s\S]*?<\/tr>/i;
  if (logoTrRegex.test(html)) {
    return html.replace(logoTrRegex, (match) => `${rowHtml}\n${match}`);
  }

  // 2. If the logo <img> is outside a <tr>, place the top block immediately before it
  const logoImgRegex = /<img\b(?![^>]*(?:reservation_qr_codes|qr_code))[^>]*>/i;
  if (logoImgRegex.test(html)) {
    return html.replace(logoImgRegex, (match) => `${blockHtml}\n${match}`);
  }

  // 3. Fallback: prepend inside the first <tbody> or <table>
  const tbodyOrTableOpenRegex = /<(?:tbody|table)\b[^>]*>/i;
  if (tbodyOrTableOpenRegex.test(html)) {
    return html.replace(tbodyOrTableOpenRegex, (match) => `${match}\n${rowHtml}`);
  }

  // 4. Fallback: prepend inside <main> or at the very start of the receipt HTML
  const mainOpenRegex = /<main\b[^>]*>/i;
  if (mainOpenRegex.test(html)) {
    return html.replace(mainOpenRegex, (match) => `${match}\n${blockHtml}\n`);
  }

  return `${blockHtml}\n${html}`;
}
