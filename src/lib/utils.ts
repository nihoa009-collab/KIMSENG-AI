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
 */
export function buildKimsengTicketUrl(
  kimsengDate: string,
  fromId: number | null,
  toId: number | null
): string {
  if (!kimsengDate || fromId === null || toId === null) {
    return `${KIMSENG_BASE_URL}/ticket-and-schedule/ticket`;
  }
  const params = new URLSearchParams({
    date: kimsengDate,
    from: String(fromId),
    to: String(toId),
  });
  return `${KIMSENG_BASE_URL}/ticket-and-schedule/ticket?${params.toString()}`;
}
