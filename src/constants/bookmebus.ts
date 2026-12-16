export interface BookMeBusLocation {
  id: number;
  name: string;
  aliases: string[];
}

export interface BookMeBusAgency {
  id: number;
  name: string;
  contactNumber: string;
  address: string;
  aliases: string[];
}

export const BOOKMEBUS_BASE_URL = "https://kimsengexpress.bookmebus.com";
export const BOOKMEBUS_FALLBACK_CAMBODIA_PHONE = "012786000";
export const BOOKMEBUS_FALLBACK_CAMBODIA_E164 = "+85512786000";

export const BOOKMEBUS_LOCATIONS: BookMeBusLocation[] = [
  {
    id: 1,
    name: "Phnom Penh",
    aliases: ["phnom penh", "phnompenh", "pnh", "pp", "ភ្នំពេញ"],
  },
  {
    id: 2,
    name: "Siem Reap",
    aliases: ["siem reap", "siemreap", "sr", "rep", "សៀមរាប"],
  },
  {
    id: 6,
    name: "Kampot",
    aliases: ["kampot", "kompot", "kp", "កំពត"],
  },
  {
    id: 7,
    name: "Mondulkiri",
    aliases: ["mondulkiri", "mondul kiri", "mk", "មណ្ឌលគិរី"],
  },
  {
    id: 18,
    name: "Kampong Cham",
    aliases: ["kampong cham", "kompong cham", "កំពង់ចាម"],
  },
  {
    id: 29,
    name: "Kep",
    aliases: ["kep", "កែប"],
  },
  {
    id: 34,
    name: "Kampong Thom",
    aliases: ["kampong thom", "kompong thom", "កំពង់ធំ"],
  },
  {
    id: 60,
    name: "Keo Sema",
    aliases: ["keo sema", "keoseima", "កែវសីមា"],
  },
  {
    id: 106,
    name: "Bousra (Mondulkiri)",
    aliases: ["bousra", "bousra (mondulkiri)", "ប៊ូស្រា"],
  },
  {
    id: 216,
    name: "Chhuk (Kampot)",
    aliases: ["chhuk", "chhuk (kampot)", "ឈូក"],
  },
  {
    id: 228,
    name: "Kampong Trach (Kampot)",
    aliases: ["kampong trach", "kampong trach (kampot)", "កំពង់ត្រាច"],
  },
  {
    id: 229,
    name: "Tani (Kampot)",
    aliases: ["tani", "tani (kampot)", "តានី"],
  },
];

export const BOOKMEBUS_AGENCIES: BookMeBusAgency[] = [
  { id: 8133, name: "CN TOUR", contactNumber: "012245303", address: "KAMPOT", aliases: ["cn tour"] },
  { id: 8139, name: "HAPPY TRAVEL", contactNumber: "095833395", address: "PHNOM PENH", aliases: ["happy travel"] },
  { id: 8130, name: "KAMA", contactNumber: "016556504", address: "KAMPOT", aliases: ["kama"] },
  { id: 8144, name: "KHMER VIEW", contactNumber: "081983567", address: "PHNOM PENH", aliases: ["khmer view"] },
  { id: 8140, name: "LM TRAVEL", contactNumber: "078688881", address: "PHNOM PENH", aliases: ["lm travel"] },
  { id: 8138, name: "MAD MONKEY", contactNumber: "012889296", address: "PHNOM PENH", aliases: ["mad monkey"] },
  { id: 8131, name: "MONKEY REPUBLIC", contactNumber: "012848390", address: "KAMPOT", aliases: ["monkey republic"] },
  { id: 8132, name: "MY PARENT", contactNumber: "010832083", address: "KAMPOT", aliases: ["my parent"] },
  { id: 7566, name: "OHANA", contactNumber: "010443994", address: "Phnom Penh", aliases: ["ohana"] },
  { id: 8129, name: "ONEDERZ KAMPOT", contactNumber: "098309551", address: "KAMPOT", aliases: ["onederz kampot"] },
  { id: 8137, name: "ONEDERZ PP", contactNumber: "086911284", address: "PHNOM PENH", aliases: ["onederz pp"] },
  { id: 8148, name: "PALM TOUR", contactNumber: "016821168", address: "PHNOM PENH", aliases: ["palm tour"] },
  { id: 8145, name: "RS GUEST HOUSE", contactNumber: "070271111", address: "PHNOM PENH", aliases: ["rs guest house"] },
  { id: 7774, name: "Romantic 169 (K.P)", contactNumber: "010988096", address: "kompot", aliases: ["romantic 169"] },
  { id: 7599, name: "SIMA", contactNumber: "099332264", address: "Kompot", aliases: ["sima", "sima express"] },
  { id: 8150, name: "SOPHEAK TOUR", contactNumber: "093702658", address: "KAMPOT", aliases: ["sopheak tour"] },
  { id: 8143, name: "SOVANNAPHUM", contactNumber: "016737021", address: "PHNOM PENH", aliases: ["sovannaphum"] },
  { id: 8141, name: "STS", contactNumber: "015676100", address: "PHNOM PENH", aliases: ["sts"] },
  { id: 8149, name: "SUN & MOON", contactNumber: "012967907", address: "PHNOM PENH", aliases: ["sun & moon", "sun and moon"] },
  { id: 8134, name: "SUNWAY", contactNumber: "012786000", address: "PHNOM PENH", aliases: ["sunway", "12go", "12go integration"] },
  { id: 7964, name: "Skan", contactNumber: "017111777", address: "Test 2", aliases: ["skan", "sk - skan"] },
  { id: 8142, name: "V SILK", contactNumber: "015363628", address: "PHNOM PENH", aliases: ["v silk"] },
  { id: 8135, name: "WEB KS", contactNumber: "060786000", address: "PHNOM PENH", aliases: ["web ks", "kimseng - web", "kimseng-web"] },
  { id: 8147, name: "WHITE CONER", contactNumber: "098978585", address: "PHNOIM PENH", aliases: ["white coner", "white corner"] },
  { id: 8136, name: "WOW NOW", contactNumber: "017786000", address: "PHNOM PENH", aliases: ["wow now", "wownow", "memotechs", "memotechs integration"] },
  { id: 8146, name: "រស្មីផ្កាឈូក", contactNumber: "092289055", address: "PHNOM PENH", aliases: ["រស្មីផ្កាឈូក"] },
];

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeCambodiaDigits(phone: string): string {
  const digits = phone.replace(/\D+/g, "");
  if (digits.startsWith("855") && digits.length >= 11) {
    return `0${digits.slice(3)}`;
  }
  if (digits.startsWith("0") && digits.length >= 9) {
    return digits;
  }
  return digits;
}

/**
 * Resolves a station/city name to its BookMeBus location ID.
 */
export function resolveBookMeBusLocationId(rawName: string): number | null {
  const normalized = normalizeText(rawName);
  if (!normalized) return null;

  for (const loc of BOOKMEBUS_LOCATIONS) {
    if (
      normalizeText(loc.name) === normalized ||
      loc.aliases.some((alias) => normalizeText(alias) === normalized)
    ) {
      return loc.id;
    }
  }

  for (const loc of BOOKMEBUS_LOCATIONS) {
    if (
      normalized.includes(normalizeText(loc.name)) ||
      loc.aliases.some(
        (alias) => alias.length >= 3 && normalized.includes(normalizeText(alias))
      )
    ) {
      return loc.id;
    }
  }

  return null;
}

/**
 * Returns the BookMeBus location name for an ID.
 */
export function getBookMeBusLocationName(id: number | null): string {
  if (id === null) return "Unknown";
  return BOOKMEBUS_LOCATIONS.find((loc) => loc.id === id)?.name ?? `ID ${id}`;
}

/**
 * Resolves the BookMeBus Agency according to explicit client mapping rules:
 * - "By: 12go Integration" -> SUNWAY (8134)
 * - "By: SIMA EXPRESS" -> SIMA (7599)
 * - "By: Memotechs Integration" -> WOW NOW (8136)
 * - "Channel: Kimseng - WEB" -> WEB KS (8135)
 * - Otherwise matches by agency name/alias or contact phone.
 */
export function resolveBookMeBusAgency(
  byRaw: string,
  telRaw: string,
  channelRaw = ""
): BookMeBusAgency | null {
  const byNorm = normalizeText(byRaw);
  const channelNorm = normalizeText(channelRaw);

  if (/\b12go\b/i.test(byNorm)) {
    return BOOKMEBUS_AGENCIES.find((a) => a.id === 8134) ?? null; // SUNWAY
  }
  if (/\bsima\b/i.test(byNorm)) {
    return BOOKMEBUS_AGENCIES.find((a) => a.id === 7599) ?? null; // SIMA
  }
  if (/\bmemotechs?\b|\bwow\s*now\b/i.test(byNorm)) {
    return BOOKMEBUS_AGENCIES.find((a) => a.id === 8136) ?? null; // WOW NOW
  }
  if (/\bkimseng\s*[-–]\s*web\b|\bweb\s*ks\b/i.test(channelNorm) || /\bweb\s*ks\b/i.test(byNorm)) {
    return BOOKMEBUS_AGENCIES.find((a) => a.id === 8135) ?? null; // WEB KS
  }

  if (byNorm) {
    for (const agency of BOOKMEBUS_AGENCIES) {
      if (
        normalizeText(agency.name) === byNorm ||
        byNorm.includes(normalizeText(agency.name)) ||
        agency.aliases.some(
          (alias) => byNorm === normalizeText(alias) || byNorm.includes(normalizeText(alias))
        )
      ) {
        return agency;
      }
    }
  }

  const telDigits = normalizeCambodiaDigits(telRaw);
  if (telDigits.length >= 8) {
    for (const agency of BOOKMEBUS_AGENCIES) {
      if (normalizeCambodiaDigits(agency.contactNumber) === telDigits) {
        return agency;
      }
    }
  }

  return null;
}

export function getBookMeBusAgencyName(id: number | null): string {
  if (id === null) return "Unknown";
  return BOOKMEBUS_AGENCIES.find((a) => a.id === id)?.name ?? `Agency ${id}`;
}
