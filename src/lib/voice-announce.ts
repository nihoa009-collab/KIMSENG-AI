export type AnnouncementPreset = "pre_boarding" | "now_boarding" | "final_call";
export type AnnouncementLanguageMode = "km_en" | "km_only" | "en_only";

export interface VoiceLocationOption {
  key: string;
  englishName: string;
  khmerName: string;
  bookmebusId?: number;
}

export interface AnnouncementBuildInput {
  preset: AnnouncementPreset;
  originEn: string;
  originKh: string;
  destinationEn: string;
  destinationKh: string;
  departureTime: string;
  plateNumber: string;
  minutesToDeparture: number;
}

export interface AnnouncementBuildOutput {
  khmerDisplay: string;
  khmerSpeech: string;
  englishDisplay: string;
  englishSpeech: string;
}

export const VOICE_LOCATIONS: VoiceLocationOption[] = [
  { key: "phnom_penh", englishName: "Phnom Penh", khmerName: "ភ្នំពេញ", bookmebusId: 1 },
  { key: "kampot", englishName: "Kampot", khmerName: "កំពត", bookmebusId: 6 },
  { key: "kep", englishName: "Kep", khmerName: "កែប", bookmebusId: 29 },
  { key: "siem_reap", englishName: "Siem Reap", khmerName: "សៀមរាប", bookmebusId: 2 },
  { key: "mondulkiri", englishName: "Mondulkiri", khmerName: "មណ្ឌលគិរី", bookmebusId: 7 },
  { key: "kampong_cham", englishName: "Kampong Cham", khmerName: "កំពង់ចាម", bookmebusId: 18 },
  { key: "kampong_thom", englishName: "Kampong Thom", khmerName: "កំពង់ធំ", bookmebusId: 34 },
  { key: "keo_sema", englishName: "Keo Sema", khmerName: "កែវសីមា", bookmebusId: 60 },
  {
    key: "bousra",
    englishName: "Bousra (Mondulkiri)",
    khmerName: "ប៊ូស្រា ខេត្តមណ្ឌលគិរី",
    bookmebusId: 106,
  },
  {
    key: "chhuk",
    englishName: "Chhuk (Kampot)",
    khmerName: "ឈូក ខេត្តកំពត",
    bookmebusId: 216,
  },
  {
    key: "kampong_trach",
    englishName: "Kampong Trach (Kampot)",
    khmerName: "កំពង់ត្រាច ខេត្តកំពត",
    bookmebusId: 228,
  },
  {
    key: "tani",
    englishName: "Tani (Kampot)",
    khmerName: "តានី ខេត្តកំពត",
    bookmebusId: 229,
  },
  {
    key: "long_set",
    englishName: "Long Set (Koh Rong)",
    khmerName: "ឡុងសិត កោះរ៉ុង",
  },
  {
    key: "koh_toch",
    englishName: "Koh Toch (Koh Rong)",
    khmerName: "កោះតូច កោះរ៉ុង",
  },
  {
    key: "rumi_pier",
    englishName: "Rumi Pier (Koh Rong Samloem)",
    khmerName: "កំពង់ផែរូមី កោះរ៉ុងសន្លឹម",
  },
];

const KHMER_DIGITS = ["០", "១", "២", "៣", "៤", "៥", "៦", "៧", "៨", "៩"];

const LETTER_TO_KHMER: Record<string, string> = {
  A: "អេ",
  B: "ប៊ី",
  C: "ស៊ី",
  D: "ឌី",
  E: "អ៊ី",
  F: "អេហ្វ",
  G: "ជី",
  H: "អេច",
  I: "អាយ",
  J: "ជេ",
  K: "ខេ",
  L: "អិល",
  M: "អិម",
  N: "អិន",
  O: "អូ",
  P: "ភី",
  Q: "ឃ្យូ",
  R: "អា",
  S: "អេស",
  T: "ធី",
  U: "យូ",
  V: "វី",
  W: "ដាប់ប៊លយូ",
  X: "អិច",
  Y: "វ៉ាយ",
  Z: "ហ្សិត",
};

/**
 * Converts ASCII digits 0-9 inside a string to Khmer Unicode numerals.
 */
export function toKhmerDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => KHMER_DIGITS[Number(d)] ?? d);
}

/**
 * Resolves a BookMeBus location ID or English/Khmer location name to a VoiceLocationOption.
 */
export function resolveVoiceLocation(nameOrId: string | number): VoiceLocationOption {
  if (typeof nameOrId === "number") {
    const byId = VOICE_LOCATIONS.find((loc) => loc.bookmebusId === nameOrId);
    if (byId) return byId;
  }

  const raw = String(nameOrId ?? "").trim();
  const norm = raw.toLowerCase().replace(/\s+/g, " ");
  if (norm) {
    const exact = VOICE_LOCATIONS.find(
      (loc) =>
        loc.key === norm ||
        loc.englishName.toLowerCase() === norm ||
        loc.khmerName === raw
    );
    if (exact) return exact;

    const partial = VOICE_LOCATIONS.find(
      (loc) =>
        norm.includes(loc.englishName.toLowerCase()) ||
        loc.englishName.toLowerCase().includes(norm) ||
        raw.includes(loc.khmerName)
    );
    if (partial) return partial;
  }

  return VOICE_LOCATIONS[0];
}

interface ParsedDepartureTime {
  hour12: number;
  minute: number;
  meridiem: "AM" | "PM";
  hour24: number;
  valid: boolean;
}

function parseDepartureTime(raw: string): ParsedDepartureTime {
  const cleaned = raw.trim().toUpperCase();
  const amPmMatch = cleaned.match(/^(\d{1,2})\s*[:.]\s*(\d{2})\s*(AM|PM)$/);
  if (amPmMatch) {
    const h = Number(amPmMatch[1]);
    const m = Number(amPmMatch[2]);
    const meridiem = amPmMatch[3] as "AM" | "PM";
    if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      const hour24 = meridiem === "AM" ? (h === 12 ? 0 : h) : h === 12 ? 12 : h + 12;
      return { hour12: h, minute: m, meridiem, hour24, valid: true };
    }
  }

  const h24Match = cleaned.match(/^(\d{1,2})\s*[:.]\s*(\d{2})$/);
  if (h24Match) {
    const h24 = Number(h24Match[1]);
    const m = Number(h24Match[2]);
    if (h24 >= 0 && h24 <= 23 && m >= 0 && m <= 59) {
      const meridiem: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
      const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
      return { hour12, minute: m, meridiem, hour24: h24, valid: true };
    }
  }

  return { hour12: 9, minute: 0, meridiem: "AM", hour24: 9, valid: false };
}

function getKhmerTimePeriod(hour24: number, minute: number): string {
  if (hour24 < 12) return "ព្រឹក";
  if (hour24 === 12 && minute === 0) return "ថ្ងៃត្រង់";
  if (hour24 < 18) return "រសៀល";
  if (hour24 < 19) return "ល្ងាច";
  return "យប់";
}

/**
 * Formats departure time for readable Khmer display (e.g., "9:00 ព្រឹក").
 */
export function formatTimeForKhmerDisplay(raw: string): string {
  const parsed = parseDepartureTime(raw);
  if (!parsed.valid) return raw.trim() || "9:00 ព្រឹក";
  const period = getKhmerTimePeriod(parsed.hour24, parsed.minute);
  return `${parsed.hour12}:${String(parsed.minute).padStart(2, "0")} ${period}`;
}

/**
 * Formats departure time for crisp Khmer TTS pronunciation (e.g., "៩ ព្រឹក" or "៩ និង ៣០ នាទីព្រឹក").
 */
export function formatTimeForKhmerSpeech(raw: string): string {
  const parsed = parseDepartureTime(raw);
  if (!parsed.valid) return toKhmerDigits(raw.trim() || "9:00 ព្រឹក");
  const period = getKhmerTimePeriod(parsed.hour24, parsed.minute);
  const hourKh = toKhmerDigits(parsed.hour12);
  if (parsed.minute === 0) {
    return `${hourKh} ${period}`;
  }
  return `${hourKh} និង ${toKhmerDigits(parsed.minute)} នាទី${period}`;
}

/**
 * Formats departure time in standard English (e.g., "9:00 AM").
 */
export function formatTimeForEnglish(raw: string): string {
  const parsed = parseDepartureTime(raw);
  if (!parsed.valid) return raw.trim() || "9:00 AM";
  return `${parsed.hour12}:${String(parsed.minute).padStart(2, "0")} ${parsed.meridiem}`;
}

/**
 * Returns a time-of-day English greeting ("Good morning", "Good afternoon", "Good evening").
 */
export function getEnglishGreetingForTime(raw: string): string {
  const parsed = parseDepartureTime(raw);
  if (!parsed.valid) return "Attention please";
  if (parsed.hour24 < 12) return "Good morning";
  if (parsed.hour24 < 18) return "Good afternoon";
  return "Good evening";
}

function expandDigitRunForKhmer(digits: string): string {
  if (!digits) return "";
  if (digits.length === 4) {
    return `${expandDigitRunForKhmer(digits.slice(0, 2))}, ${expandDigitRunForKhmer(digits.slice(2))}`;
  }
  if (digits.startsWith("0")) {
    const zeros = digits.match(/^0+/)?.[0] ?? "";
    const rest = digits.slice(zeros.length);
    const parts = Array.from({ length: zeros.length }, () => "សូន្យ");
    if (rest) parts.push(toKhmerDigits(rest));
    return parts.join(" ");
  }
  return toKhmerDigits(digits);
}

/**
 * Formats a vehicle plate number (e.g. "2AK 57-01") into natural Khmer phonetics without hyphens.
 */
export function formatPlateForKhmerSpeech(plate: string): string {
  const cleaned = plate.trim().toUpperCase();
  if (!cleaned) return "";

  const tokens = cleaned.split(/[^A-Z0-9]+/).filter(Boolean);
  const spokenTokens = tokens.map((token) => {
    const parts = token.match(/[A-Z]+|\d+/g) ?? [];
    return parts
      .map((part) => {
        if (/^\d+$/.test(part)) {
          return expandDigitRunForKhmer(part);
        }
        return part
          .split("")
          .map((ch) => LETTER_TO_KHMER[ch] ?? ch)
          .join(" ");
      })
      .join(" ");
  });

  return spokenTokens.join(", ");
}

/**
 * Formats a vehicle plate number (e.g. "2AK 57-01") cleanly for English TTS without hyphens.
 */
export function formatPlateForEnglishSpeech(plate: string): string {
  const cleaned = plate.trim().toUpperCase();
  if (!cleaned) return "";

  const tokens = cleaned.split(/[^A-Z0-9]+/).filter(Boolean);
  const spokenTokens = tokens.map((token) => {
    const parts = token.match(/[A-Z]+|\d+/g) ?? [];
    return parts.map((part) => part.split("").join(" ")).join(" ");
  });

  return spokenTokens.join(", ");
}

/**
 * Builds both human-readable Display scripts and TTS-optimized Speech scripts in Khmer and English.
 */
export function buildBoardingAnnouncement(input: AnnouncementBuildInput): AnnouncementBuildOutput {
  const originEn = input.originEn.trim() || "Phnom Penh";
  const originKh = input.originKh.trim() || "ភ្នំពេញ";
  const destEn = input.destinationEn.trim() || "Kampot";
  const destKh = input.destinationKh.trim() || "កំពត";

  const timeKhDisplay = formatTimeForKhmerDisplay(input.departureTime);
  const timeKhSpeech = formatTimeForKhmerSpeech(input.departureTime);
  const timeEn = formatTimeForEnglish(input.departureTime);
  const greetingEn = getEnglishGreetingForTime(input.departureTime);

  const plateRaw = input.plateNumber.trim().toUpperCase();
  const plateKhSpeech = formatPlateForKhmerSpeech(plateRaw);
  const plateEnSpeech = formatPlateForEnglishSpeech(plateRaw);

  const mins = Math.max(1, Math.min(60, Math.round(input.minutesToDeparture || 10)));
  const minsKh = toKhmerDigits(mins);

  if (input.preset === "now_boarding") {
    const plateDispKh = plateRaw ? ` រថយន្តពាក់ស្លាកលេខ ${plateRaw}` : "";
    const plateSpkKh = plateKhSpeech ? ` រថយន្តពាក់ស្លាកលេខ ${plateKhSpeech}` : "";
    const plateDispEn = plateRaw ? `, vehicle plate number ${plateRaw},` : "";
    const plateSpkEn = plateEnSpeech ? `, vehicle plate number ${plateEnSpeech},` : "";

    return {
      khmerDisplay: `សូមជម្រាបសួរ លោក លោកស្រី អ្នកនាងកញ្ញា ដែលជាភ្ញៀវជាតិ និងអន្តរជាតិ ជាទីគោរព និងជាទីមេត្រី។ រថយន្តទំនើប គីមសេង អិចប្រេស ដែលចេញដំណើរពី ${originKh} ទៅកាន់ ${destKh} នៅវេលាម៉ោង ${timeKhDisplay}${plateDispKh} ពេលនេះបានត្រៀមរួចរាល់សម្រាប់ការឡើងរថយន្តហើយ។ សូមអញ្ជើញអតិថិជនទាំងអស់ ត្រៀមសំបុត្រ អីវ៉ាន់ដែលមានតម្លៃសូមរក្សាទុកជាប់នឹងខ្លួន និងសូមអញ្ជើញទៅកាន់រថយន្តនៅពេលនេះ។ សូមគោរពជូនពរ ធ្វើដំណើរប្រកបដោយសុខសុវត្ថិភាពគ្រប់ទីកន្លែង។ សូមអរគុណ!`,
      khmerSpeech: `សូមជម្រាបសួរ លោក លោកស្រី អ្នកនាងកញ្ញា ដែលជាភ្ញៀវជាតិ និងអន្តរជាតិ ជាទីគោរព និងជាទីមេត្រី។ រថយន្តទំនើប គីមសេង អិចប្រេស ដែលចេញដំណើរពី ${originKh} ទៅកាន់ ${destKh} នៅវេលាម៉ោង ${timeKhSpeech}${plateSpkKh} ពេលនេះបានត្រៀមរួចរាល់សម្រាប់ការឡើងរថយន្តហើយ។ សូមអញ្ជើញអតិថិជនទាំងអស់ ត្រៀមសំបុត្រ អីវ៉ាន់ដែលមានតម្លៃសូមរក្សាទុកជាប់នឹងខ្លួន និងសូមអញ្ជើញទៅកាន់រថយន្តនៅពេលនេះ។ សូមគោរពជូនពរ ធ្វើដំណើរប្រកបដោយសុខសុវត្ថិភាពគ្រប់ទីកន្លែង។ សូមអរគុណ!`,
      englishDisplay: `${greetingEn}, ladies and gentlemen, and welcome to Kimseng Express. Our VIP van departing from ${originEn} to ${destEn} at ${timeEn}${plateDispEn} is now ready for boarding. Please have your ticket ready, keep all valuable items with you personally, and proceed to the vehicle now. We wish you a safe and pleasant journey. Thank you.`,
      englishSpeech: `${greetingEn}, ladies and gentlemen, and welcome to Kimseng Express. Our VIP van departing from ${originEn} to ${destEn} at ${timeEn}${plateSpkEn} is now ready for boarding. Please have your ticket ready, keep all valuable items with you personally, and proceed to the vehicle now. We wish you a safe and pleasant journey. Thank you.`,
    };
  }

  if (input.preset === "final_call") {
    const plateDispKh = plateRaw ? ` រថយន្តពាក់ស្លាកលេខ ${plateRaw}` : "";
    const plateSpkKh = plateKhSpeech ? ` រថយន្តពាក់ស្លាកលេខ ${plateKhSpeech}` : "";
    const plateDispEn = plateRaw ? `, vehicle plate number ${plateRaw},` : "";
    const plateSpkEn = plateEnSpeech ? `, vehicle plate number ${plateEnSpeech},` : "";

    return {
      khmerDisplay: `សេចក្តីជូនដំណឹងចុងក្រោយ! សូមគោរពអញ្ជើញ លោក លោកស្រី អ្នកនាងកញ្ញា ដែលធ្វើដំណើរជាមួយរថយន្តទំនើប គីមសេង អិចប្រេស ពី ${originKh} ទៅកាន់ ${destKh} វេលាម៉ោង ${timeKhDisplay}${plateDispKh} សូមមេត្តារួសរាន់អញ្ជើញទៅកាន់រថយន្តជាបន្ទាន់ ព្រោះរថយន្តនឹងចេញដំណើរក្នុងពេលបន្តិចទៀតនេះហើយ។ អីវ៉ាន់ដែលមានតម្លៃ សូមរក្សាទុកជាប់នឹងខ្លួន។ សូមអរគុណ!`,
      khmerSpeech: `សេចក្តីជូនដំណឹងចុងក្រោយ! សូមគោរពអញ្ជើញ លោក លោកស្រី អ្នកនាងកញ្ញា ដែលធ្វើដំណើរជាមួយរថយន្តទំនើប គីមសេង អិចប្រេស ពី ${originKh} ទៅកាន់ ${destKh} វេលាម៉ោង ${timeKhSpeech}${plateSpkKh} សូមមេត្តារួសរាន់អញ្ជើញទៅកាន់រថយន្តជាបន្ទាន់ ព្រោះរថយន្តនឹងចេញដំណើរក្នុងពេលបន្តិចទៀតនេះហើយ។ អីវ៉ាន់ដែលមានតម្លៃ សូមរក្សាទុកជាប់នឹងខ្លួន។ សូមអរគុណ!`,
      englishDisplay: `Final boarding call! Attention Kimseng Express passengers traveling from ${originEn} to ${destEn} at ${timeEn}${plateDispEn}. The van is departing shortly. Please keep all valuable items with you and proceed to the vehicle immediately. Thank you.`,
      englishSpeech: `Final boarding call! Attention Kimseng Express passengers traveling from ${originEn} to ${destEn} at ${timeEn}${plateSpkEn}. The van is departing shortly. Please keep all valuable items with you and proceed to the vehicle immediately. Thank you.`,
    };
  }

  // Default: pre_boarding (User's polished hospitality script)
  const plateDispKh = plateRaw ? `រថយន្តពាក់ស្លាកលេខ ${plateRaw} ` : "រថយន្ត ";
  const plateSpkKh = plateKhSpeech ? `រថយន្តពាក់ស្លាកលេខ ${plateKhSpeech} ` : "រថយន្ត ";
  const plateDispEn = plateRaw ? `, vehicle plate number ${plateRaw},` : "";
  const plateSpkEn = plateEnSpeech ? `, vehicle plate number ${plateEnSpeech},` : "";

  return {
    khmerDisplay: `សូមជម្រាបសួរ លោក លោកស្រី អ្នកនាងកញ្ញា ដែលជាភ្ញៀវជាតិ និងអន្តរជាតិ ជាទីគោរព និងជាទីមេត្រី។ សូមស្វាគមន៍មកកាន់ រថយន្តទំនើប គីមសេង អិចប្រេស ដែលចេញដំណើរពី ${originKh} ទៅកាន់ ${destKh} នៅវេលាម៉ោង ${timeKhDisplay}។ ${plateDispKh}នឹងចេញដំណើរក្នុងរយៈពេល ${mins} នាទីទៀត។ សូមអញ្ជើញអតិថិជនទាំងអស់ មេត្តារៀបចំសម្ភារៈធ្វើដំណើរឱ្យបានរួចរាល់ ឯអីវ៉ាន់ដែលមានតម្លៃ សូមរក្សាទុកជាប់នឹងខ្លួន និងសូមអញ្ជើញទៅកាន់រថយន្ត។ ប្រសិនបើមានតម្រូវការប្រើប្រាស់បន្ទប់ទឹក សូមមេត្តារួសរាន់។ សូមគោរពជូនពរ លោក លោកស្រី អ្នកនាងកញ្ញាទាំងអស់ ធ្វើដំណើរប្រកបដោយសុខសុវត្ថិភាពគ្រប់ទីកន្លែង។ សូមអរគុណ!`,
    khmerSpeech: `សូមជម្រាបសួរ លោក លោកស្រី អ្នកនាងកញ្ញា ដែលជាភ្ញៀវជាតិ និងអន្តរជាតិ ជាទីគោរព និងជាទីមេត្រី។ សូមស្វាគមន៍មកកាន់ រថយន្តទំនើប គីមសេង អិចប្រេស ដែលចេញដំណើរពី ${originKh} ទៅកាន់ ${destKh} នៅវេលាម៉ោង ${timeKhSpeech}។ ${plateSpkKh}នឹងចេញដំណើរក្នុងរយៈពេល ${minsKh} នាទីទៀត។ សូមអញ្ជើញអតិថិជនទាំងអស់ មេត្តារៀបចំសម្ភារៈធ្វើដំណើរឱ្យបានរួចរាល់ ឯអីវ៉ាន់ដែលមានតម្លៃ សូមរក្សាទុកជាប់នឹងខ្លួន និងសូមអញ្ជើញទៅកាន់រថយន្ត។ ប្រសិនបើមានតម្រូវការប្រើប្រាស់បន្ទប់ទឹក សូមមេត្តារួសរាន់។ សូមគោរពជូនពរ លោក លោកស្រី អ្នកនាងកញ្ញាទាំងអស់ ធ្វើដំណើរប្រកបដោយសុខសុវត្ថិភាពគ្រប់ទីកន្លែង។ សូមអរគុណ!`,
    englishDisplay: `${greetingEn}, ladies and gentlemen, national and international guests, and welcome to Kimseng Express. Our VIP van departing from ${originEn} to ${destEn} at ${timeEn}${plateDispEn} will depart in ${mins} minutes. Please prepare your luggage, keep all valuable items with you personally, and proceed to the vehicle for boarding. If you need to use the restroom before departure, please do so promptly. We wish you a safe and pleasant journey. Thank you.`,
    englishSpeech: `${greetingEn}, ladies and gentlemen, national and international guests, and welcome to Kimseng Express. Our VIP van departing from ${originEn} to ${destEn} at ${timeEn}${plateSpkEn} will depart in ${mins} minutes. Please prepare your luggage, keep all valuable items with you personally, and proceed to the vehicle for boarding. If you need to use the restroom before departure, please do so promptly. We wish you a safe and pleasant journey. Thank you.`,
  };
}

/**
 * Splits long text into chunks under `maxLen` characters on sentence/clause boundaries for TTS APIs.
 */
export function splitTextIntoTtsChunks(text: string, maxLen = 170): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  if (normalized.length <= maxLen) return [normalized];

  const sentenceParts = normalized
    .split(/(?<=[។.!?])\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";

  const pushPart = (part: string) => {
    if (part.length <= maxLen) {
      if (!current) {
        current = part;
      } else if (`${current} ${part}`.length <= maxLen) {
        current = `${current} ${part}`;
      } else {
        chunks.push(current);
        current = part;
      }
      return;
    }

    // Sub-split long sentence on commas or spaces
    const subParts = part.split(/(?<=[,;:])\s*/).filter(Boolean);
    for (const sub of subParts) {
      if (sub.length <= maxLen) {
        if (!current) {
          current = sub;
        } else if (`${current} ${sub}`.length <= maxLen) {
          current = `${current} ${sub}`;
        } else {
          chunks.push(current);
          current = sub;
        }
      } else {
        const words = sub.split(/\s+/).filter(Boolean);
        for (const word of words) {
          if (word.length > maxLen) {
            if (current) {
              chunks.push(current);
              current = "";
            }
            for (let i = 0; i < word.length; i += maxLen) {
              chunks.push(word.slice(i, i + maxLen));
            }
          } else if (!current) {
            current = word;
          } else if (`${current} ${word}`.length <= maxLen) {
            current = `${current} ${word}`;
          } else {
            chunks.push(current);
            current = word;
          }
        }
      }
    }
  };

  for (const part of sentenceParts) {
    pushPart(part);
  }
  if (current) chunks.push(current);

  return chunks;
}
