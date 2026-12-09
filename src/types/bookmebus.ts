import type { BookingStatus } from "@/types/booking";

export type BookMeBusTaskType = "hold" | "edit_phone";

export interface ParsedBookMeBusBooking {
  rawText: string;
  taskType?: BookMeBusTaskType;
  ticketId: string;
  passengerName?: string;
  refNo?: string;
  fromRaw: string;
  toRaw: string;
  fromId: number | null;
  toId: number | null;
  bookmebusDate: string; // DD/MM/YYYY
  isoDate: string; // YYYY-MM-DD
  departureTime: string; // hh:mm AM/PM
  seats: string[];
  byRaw: string;
  agencyId: number | null;
  agencyName: string;
  description: string;
  phoneRaw: string;
  normalizedPhone: string;
  isForeignPhone: boolean;
  warnings: string[];
}

export interface BookMeBusQueueItem extends ParsedBookMeBusBooking {
  id: string;
  status: BookingStatus;
  createdAt: string;
  updatedAt: string;
  statusMessage?: string;
  matchedScheduleText?: string;
  reservationNumber?: string;
  reservationUrl?: string;
  durationMs?: number;
  targetUrl: string;
}

export interface LiveBookMeBusTransaction {
  obfuscatedId: string;
  reservationNo: string;
  amount: string;
  trip: string;
  depart: string;
  seats: string;
  contact: string;
  ticketType: string;
  issuer: string;
  status: string;
  issuedAt: string;
  detailUrl: string;
  sellTicketsUrl?: string;
}

export interface BookMeBusAuthStatus {
  hasSavedSession: boolean;
  lastAuthenticatedAt: string | null;
  usernameHint: string | null;
  hasSavedCredentials: boolean;
  hasEnvCredentials: boolean;
}
