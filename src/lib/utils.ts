import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { KIMSENG_BASE_URL } from "@/constants/routes";

/**
 * Merges Tailwind CSS class names cleanly.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Builds the Kimseng Express ticket & schedule URL for a given date (DD-MM-YYYY) and route IDs.
 * When departureTime is provided, appends #ks_time=<time> so the KS Chrome extension can auto-open that schedule's seats.
 */
export function buildKimsengTicketUrl(
  kimsengDate: string,
  fromId: number | null,
  toId: number | null,
  departureTime?: string
): string {
  const hashSuffix = departureTime?.trim()
    ? `#ks_time=${encodeURIComponent(departureTime.trim())}`
    : "";
  if (!kimsengDate || fromId === null || toId === null) {
    return `${KIMSENG_BASE_URL}/ticket-and-schedule/ticket${hashSuffix}`;
  }
  const params = new URLSearchParams({
    date: kimsengDate,
    from: String(fromId),
    to: String(toId),
  });
  return `${KIMSENG_BASE_URL}/ticket-and-schedule/ticket?${params.toString()}${hashSuffix}`;
}
