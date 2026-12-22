export interface BoardingTripOption {
  tripId: number;
  fromStopId: number;
  toStopId: number;
  departureTime: string; // normalized "hh:mm AM/PM"
  vehicleName: string;   // e.g. "VIP VAN"
  departureOver: boolean;
  serviceAvailable: boolean;
}

export type BoardingSeatStatus = "blank" | "paid" | "on_hold" | "blocked";

export interface BoardingSeatData {
  label: string;
  rowIndex: number;
  colIndex: number;
  status: BoardingSeatStatus;
  rawStatus: number;
  reservationNumber: string;
  reservationBadgeCode: string;
  channelBadge: string;
  bmbLegBadge: string;
  referenceCode: string;
  isRequestPickup: boolean;
  fare: string;
  amount: string;
  reservationUrl: string;
  passengerName: string;
  gender: string;
  nationality: string;
  phone: string;
  secondaryPhone: string;
  email: string;
  issuer: string;
  createdAt: string;
  ticketType: string;
  description: string;
  pickupAddress: string;
  pickupNote: string;
  direction: string;
  reservationStatusText: string;
  relatedSeats: string;
  fingerprint: string;
}

export interface BoardingGridResponse {
  ok: boolean;
  authenticated: boolean;
  message?: string;
  originId: number;
  destinationId: number;
  originName: string;
  destinationName: string;
  bookmebusDate: string; // DD/MM/YYYY
  isoDate: string; // YYYY-MM-DD
  trips: BoardingTripOption[];
  selectedTrip: BoardingTripOption | null;
  vehicleType: string;
  plateNumber: string;
  driverSummary: string;
  checkInState: string;
  rows: number;
  cols: number;
  cells: Array<Array<BoardingSeatData | null>>;
  sellTicketsUrl: string;
  departureListUrl: string;
  fetchedAt: string;
}

export type SeatCheckInStatus = "present" | "en_route" | "went_early" | "no_show";

export interface BoardingSheetAnnotations {
  sheetKey: string;
  updatedAt: string;
  checkedSeats: Record<string, boolean>; // keys: seat label "1" .. "15" (present === true)
  seatStatuses?: Record<string, SeatCheckInStatus>;
  descriptionOverrides?: Record<string, string>;
  driverNote?: string;
  plateOverride?: string;
  cashOrTripNote?: string;
}

export interface SeatDiffAlert {
  seatLabel: string;
  kind: "new_booking" | "seat_changed" | "info_updated";
  label: string;
  detail?: string;
  fingerprint: string;
}
