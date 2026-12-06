export interface KimsengLocation {
  id: number;
  name: string;
  label: string;
  aliases: string[];
}

export const KIMSENG_BASE_URL = "https://admin.kimsengexpress.com";

export const KIMSENG_LOCATIONS: KimsengLocation[] = [
  {
    id: 13,
    name: "Phnom Penh",
    label: "Phnom Penh ( Phnom Penh )",
    aliases: ["phnom penh", "phnompenh", "pp", "ភ្នំពេញ"],
  },
  {
    id: 8,
    name: "Kampot",
    label: "Kampot ( Kampot )",
    aliases: ["kampot", "កំពត"],
  },
  {
    id: 18,
    name: "Siem Reap",
    label: "Siem Reap ( Siem Reap )",
    aliases: ["siem reap", "siemreap", "sr", "សៀមរាប"],
  },
  {
    id: 12,
    name: "Mondulkiri",
    label: "Mondulkiri ( Mondul Kiri )",
    aliases: ["mondulkiri", "mondul kiri", "មណ្ឌលគិរី"],
  },
  {
    id: 29,
    name: "Long Set (Koh Rong)",
    label: "Long Set (Koh Rong) ( Koh Rong )",
    aliases: ["long set", "koh rong", "long set (koh rong)", "long set koh rong"],
  },
  {
    id: 67,
    name: "Koh Toch (Koh Rong)",
    label: "Koh Toch (Koh Rong) ( Koh Rong )",
    aliases: ["koh toch", "koh toch (koh rong)", "koh toch koh rong"],
  },
  {
    id: 32,
    name: "Rumi Pier (Koh Rong Samloem)",
    label: "Rumi Pier (Koh Rong Samloem) ( Koh Rong Samloem )",
    aliases: [
      "rumi pier",
      "koh rong samloem",
      "koh rong sanloem",
      "samloem",
      "sanloem",
      "rumi pier (koh rong samloem)",
    ],
  },
];

function normalizeLocationText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Resolves a location name or alias from a Telegram message into a Kimseng Express location ID.
 */
export function resolveLocationId(rawName: string): number | null {
  const normalized = normalizeLocationText(rawName);
  if (!normalized) return null;

  for (const loc of KIMSENG_LOCATIONS) {
    if (
      normalizeLocationText(loc.name) === normalized ||
      loc.aliases.some((alias) => normalizeLocationText(alias) === normalized)
    ) {
      return loc.id;
    }
  }

  for (const loc of KIMSENG_LOCATIONS) {
    if (
      normalized.includes(normalizeLocationText(loc.name)) ||
      loc.aliases.some(
        (alias) => alias.length >= 4 && normalized.includes(normalizeLocationText(alias))
      )
    ) {
      return loc.id;
    }
  }

  return null;
}

/**
 * Returns the canonical Kimseng Express location name for a numeric ID.
 */
export function getLocationName(id: number | null): string {
  if (id === null) return "Unknown";
  return KIMSENG_LOCATIONS.find((loc) => loc.id === id)?.name ?? `ID ${id}`;
}
