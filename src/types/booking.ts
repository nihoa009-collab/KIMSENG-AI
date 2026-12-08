export type BookingStatus =
  | "queued"
  | "processing"
  | "booked"
  | "dry_run_ok"
  | "conflict"
  | "failed";

export interface ParsedTelegramBooking {
  rawText: string;
  fromRaw: string;
  toRaw: string;
  fromId: number | null;
  toId: number | null;
  kimsengDate: string;
  departureTime: string;
  seats: string[];
  warnings: string[];
}

export interface SeatConflictInfo {
  seat: string;
  label: string;
  phoneNumber?: string;
  displayText: string;
  createdByRaw?: string;
  ticketId?: string;
}

export interface BookingQueueItem extends ParsedTelegramBooking {
  id: string;
  status: BookingStatus;
  createdAt: string;
  updatedAt: string;
  statusMessage?: string;
  matchedScheduleText?: string;
  durationMs?: number;
  conflictDetails?: SeatConflictInfo[];
  targetUrl: string;
}

export interface ExecutionOptions {
  dryRun?: boolean;
  headless?: boolean;
}

export interface LiveKimsengTransaction {
  bookingId: string;
  bookingNo: string;
  fromLocation: string;
  toLocation: string;
  departureDate: string;
  departureTime: string;
  seats: string[];
  totalAmount: number;
  status: number;
  paymentStatus: number;
  createdAt: number;
  targetUrl?: string;
}
