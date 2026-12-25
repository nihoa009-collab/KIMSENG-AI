import type { AgencyChannel, AgencyCodeKind, AgencyRegion } from "@/lib/agency-report/shared";

export interface AgencyDefinition {
  key: string;
  label: string;
  region: AgencyRegion;
  codeKind: AgencyCodeKind;
  /** Lower-case substrings matched against the BookMeBus agency name. */
  match: string[];
}

/**
 * Known agencies. The key becomes the stable identifier of the agency in the report.
 * Unknown agency names are still reported (see classifySeat) - add them here to rename
 * them or to force a region.
 */
export const AGENCY_DEFINITIONS: AgencyDefinition[] = [
  // Online partners (BookMeBus code = reservation number)
  { key: "WEBSITE", label: "Website", region: "phnompenh", codeKind: "reservation", match: ["web ks", "kimseng - web", "kimseng-web"] },
  { key: "12GO", label: "1 2 GO", region: "phnompenh", codeKind: "reservation", match: ["sunway", "12go"] },
  { key: "SIMA", label: "SIMA", region: "phnompenh", codeKind: "reservation", match: ["sima"] },
  { key: "WOWNOW", label: "WOW NOW", region: "phnompenh", codeKind: "reservation", match: ["wow now", "wownow", "memotechs"] },
  // Kampot agencies
  { key: "ONEDERZ_KP", label: "ONEDERZ KP", region: "kampot", codeKind: "voucher", match: ["onederz kampot"] },
  { key: "KAMA", label: "KAMA", region: "kampot", codeKind: "voucher", match: ["kama"] },
  { key: "MONKEY_REPUBLIC", label: "MONKEY REPUBLIC", region: "kampot", codeKind: "voucher", match: ["monkey republic"] },
  { key: "MY_PARENTS", label: "MY PARENTS", region: "kampot", codeKind: "voucher", match: ["my parent"] },
  { key: "ROMANTIC_169", label: "ROMANTIC 169", region: "kampot", codeKind: "voucher", match: ["romantic 169"] },
  { key: "CN_TOUR", label: "CN TOUR", region: "kampot", codeKind: "voucher", match: ["cn tour"] },
  { key: "SOPHEAK_TOUR", label: "SOPHEAK TOUR", region: "kampot", codeKind: "voucher", match: ["sopheak"] },
  // Phnom Penh agencies
  { key: "ONEDERZ_PP", label: "ONEDERZ PP", region: "phnompenh", codeKind: "voucher", match: ["onederz pp"] },
  { key: "V_SILK", label: "V SILK", region: "phnompenh", codeKind: "voucher", match: ["v silk"] },
  { key: "HAPPY_TRAVEL", label: "HAPPY TRAVEL", region: "phnompenh", codeKind: "voucher", match: ["happy travel"] },
  { key: "LM", label: "LM", region: "phnompenh", codeKind: "voucher", match: ["lm travel"] },
  { key: "MAD_MONKEY", label: "MAD MONKEY", region: "phnompenh", codeKind: "voucher", match: ["mad monkey"] },
  { key: "STS", label: "STS", region: "phnompenh", codeKind: "voucher", match: ["sts"] },
  { key: "KHMER_VIEW", label: "KHMER VIEW", region: "phnompenh", codeKind: "voucher", match: ["khmer view"] },
  { key: "SOVANNAPHUM", label: "SOVANNAPHUM", region: "phnompenh", codeKind: "voucher", match: ["sovannaphum", "sovanphum"] },
  { key: "RS", label: "RS GUEST HOUSE", region: "phnompenh", codeKind: "voucher", match: ["rs guest"] },
  { key: "RASMEY", label: "រស្មីផ្កាឈូក", region: "phnompenh", codeKind: "voucher", match: ["រស្មីផ្កាឈូក"] },
  { key: "WHITE_CORNER", label: "WHITE CORNER", region: "phnompenh", codeKind: "voucher", match: ["white coner", "white corner"] },
  { key: "OHANA", label: "OHANA", region: "phnompenh", codeKind: "voucher", match: ["ohana"] },
  { key: "SUN_MOON", label: "SUN & MOON", region: "phnompenh", codeKind: "voucher", match: ["sun & moon", "sun and moon"] },
  { key: "PALM_TOUR", label: "PALM TOUR", region: "phnompenh", codeKind: "voucher", match: ["palm tour"] },
  { key: "SALOMON", label: "SALOMON", region: "phnompenh", codeKind: "voucher", match: ["salomon"] },
  { key: "QUEEN_WOOD", label: "QUEEN WOOD", region: "phnompenh", codeKind: "voucher", match: ["queen wood"] },
  // Siem Reap agencies
  { key: "KC_DERM_KRALANH", label: "KC ដើមក្រឡាញ់", region: "siemreap", codeKind: "voucher", match: ["kc ដើមក្រឡាញ់", "ដើមក្រឡាញ់"] },
  { key: "PU_CHOY", label: "ពូចយដំដែក", region: "siemreap", codeKind: "voucher", match: ["ពូចយដំដែក", "គ្រូចយដំដែក"] },
  { key: "MEY_TRAVEL", label: "MEY TRAVEL & TOUR", region: "siemreap", codeKind: "voucher", match: ["mey travel"] },
  { key: "ANGKOR_PICH", label: "Angkor Pich (APS)", region: "siemreap", codeKind: "voucher", match: ["angkor pich", "aps"] },
  { key: "BAYON", label: "BAYON", region: "siemreap", codeKind: "voucher", match: ["bayon"] },
  { key: "ANGKOR_CLASSICAL", label: "Angkor Classical", region: "siemreap", codeKind: "voucher", match: ["angkor classical"] },
  { key: "MARY_SERVICE", label: "MARY SERVICE", region: "siemreap", codeKind: "voucher", match: ["mary service", "happy smile"] },
  { key: "KEO_CHENDA", label: "កែវចិន្តា", region: "siemreap", codeKind: "voucher", match: ["កែវចិន្តា"] },
  { key: "KHMER_FLY", label: "KHMER FLY", region: "siemreap", codeKind: "voucher", match: ["khmer fly"] },
  { key: "LIN_TRAVEL", label: "Lin Travel", region: "siemreap", codeKind: "voucher", match: ["lin travel"] },
  { key: "PAP", label: "P A P", region: "siemreap", codeKind: "voucher", match: ["p a p"] },
  { key: "FIRA", label: "FIRA", region: "siemreap", codeKind: "voucher", match: ["fira"] },
  { key: "VAN_VATH", label: "VAN VATH", region: "siemreap", codeKind: "voucher", match: ["van vath"] },
  { key: "EASY_GO", label: "Easy Go", region: "siemreap", codeKind: "voucher", match: ["easy go"] },
  { key: "MASTER", label: "Master", region: "siemreap", codeKind: "voucher", match: ["master"] },
  { key: "NAMO_TRAVEL", label: "NAMO TRAVEL", region: "siemreap", codeKind: "voucher", match: ["namo travel", "mamo travel"] },
  { key: "SOK_KHEANG", label: "សុខឃាង", region: "siemreap", codeKind: "voucher", match: ["សុខឃាង"] },
];

export interface SeatClassification {
  channel: AgencyChannel;
  agencyKey: string;
  agencyName: string;
  region: AgencyRegion;
  codeKind: AgencyCodeKind;
}

export const CHANNEL_LABELS: Record<Exclude<AgencyChannel, "agency">, string> = {
  app: "APP",
  redbus: "REDBUS",
  bookmebus: "BOOKMEBUS",
};

const SIEM_REAP_ID = 2;

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function nameMatches(agency: string, pattern: string): boolean {
  const p = normalize(pattern);
  if (p.length > 4) return agency.includes(p);
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, "i").test(agency);
}

function makeKey(name: string): string {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || "UNKNOWN";
}

/**
 * Decides which report sheet a BookMeBus seat belongs to.
 * Returns null for seats that are not part of any agency/OTA report (e.g. counter sales).
 */
export function classifySeat(input: {
  ticketType: string;
  agencyName: string;
  issuer: string;
  fromId: number;
  toId: number;
}): SeatClassification | null {
  const type = normalize(input.ticketType);
  const agency = normalize(input.agencyName);
  const issuer = normalize(input.issuer);

  if (type.includes("redbus") || issuer.includes("redbus") || agency.includes("redbus")) {
    return { channel: "redbus", agencyKey: "REDBUS", agencyName: "REDBUS", region: "phnompenh", codeKind: "trip" };
  }
  if (/online[ _-]?booking/.test(type)) {
    return { channel: "app", agencyKey: "APP", agencyName: "APP", region: "phnompenh", codeKind: "trip" };
  }

  if (agency) {
    const def = AGENCY_DEFINITIONS.find((d) => d.match.some((m) => nameMatches(agency, m)));
    if (def) {
      return {
        channel: "agency",
        agencyKey: def.key,
        agencyName: def.label,
        region: def.region,
        codeKind: def.codeKind,
      };
    }
    const region: AgencyRegion =
      input.fromId === SIEM_REAP_ID || input.toId === SIEM_REAP_ID ? "siemreap" : "phnompenh";
    return {
      channel: "agency",
      agencyKey: makeKey(input.agencyName),
      agencyName: input.agencyName.trim(),
      region,
      codeKind: "voucher",
    };
  }

  if (type === "bookmebus" || type.startsWith("bookmebus")) {
    return { channel: "bookmebus", agencyKey: "BOOKMEBUS", agencyName: "BOOKMEBUS", region: "phnompenh", codeKind: "trip" };
  }
  return null;
}
