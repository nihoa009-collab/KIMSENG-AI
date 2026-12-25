/**
 * Extracts paper voucher codes from a BookMeBus reservation description.
 *
 * Supported shapes (agency staff write several seats on one reservation):
 *   "003019"            -> ["3019"]
 *   "003019,20,21"      -> ["3019", "3020", "3021"]   (short numbers replace the last digits)
 *   "003099,100"        -> ["3099", "3100"]
 *   "3019, 3020"        -> ["3019", "3020"]
 *   "3019-21"           -> ["3019", "3020", "3021"]   (range)
 *   "John 003019,20"    -> ["3019", "3020"]           (other words are ignored)
 */
const MAX_CODES = 30;

function stripLeadingZeros(code: string): string {
  const stripped = code.replace(/^0+/, "");
  return stripped === "" ? "0" : stripped;
}

function expandShort(base: string, short: string): string {
  if (short.length >= base.length) return short;
  return base.slice(0, base.length - short.length) + short;
}

export function parseVoucherCodes(description: string): string[] {
  const text = (description ?? "").replace(/\u200b/g, " ");
  if (!text.trim()) return [];

  // First digit run of 3-8 digits (longer runs are phone numbers).
  const firstRe = /(?<!\d)(\d{3,8})(?!\d)/g;
  let first: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = firstRe.exec(text)) !== null) {
    first = match;
    break;
  }
  if (!first) return [];

  const base = first[1];
  const codes: string[] = [base];
  let cursor = first.index + base.length;

  const nextRe = /^\s*([,&+/]|-|–|to)\s*(\d{1,8})(?!\d)/i;
  for (;;) {
    const rest = text.slice(cursor);
    const nm = nextRe.exec(rest);
    if (!nm) break;
    const sep = nm[1].toLowerCase();
    const digits = nm[2];
    cursor += nm[0].length;

    if (sep === "-" || sep === "–" || sep === "to") {
      const endCode = expandShort(base, digits);
      const startNum = Number(codes[codes.length - 1]);
      const endNum = Number(endCode);
      if (Number.isFinite(startNum) && Number.isFinite(endNum) && endNum > startNum && endNum - startNum < MAX_CODES) {
        for (let n = startNum + 1; n <= endNum; n++) {
          codes.push(String(n).padStart(base.length, "0"));
        }
      } else {
        codes.push(endCode);
      }
    } else {
      codes.push(expandShort(base, digits));
    }
    if (codes.length >= MAX_CODES) break;
  }

  return codes.map(stripLeadingZeros);
}

/**
 * Assigns parsed voucher codes to seats (sorted numerically) of one reservation.
 */
export function assignVouchersToSeats(
  description: string,
  seats: string[]
): { vouchers: string[]; issue: "" | "missing" | "count" } {
  const codes = parseVoucherCodes(description);
  if (codes.length === 0) {
    return { vouchers: seats.map(() => ""), issue: "missing" };
  }
  const vouchers = seats.map((_, i) => codes[i] ?? "");
  return { vouchers, issue: codes.length === seats.length ? "" : "count" };
}
