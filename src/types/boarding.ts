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
  checkInState: string;
  rows: number;
  cols: number;
  cells: Array<Array<BoardingSeatData | null>>;
  sellTicketsUrl: string;
  fetchedAt: string;
}

export type InkTool =
  | "pen_blue"
  | "pen_black"
  | "pen_red"
  | "highlighter_green"
  | "eraser"
  | "scroll";

export type StrokeTool =
  | "pen_blue"
  | "pen_black"
  | "pen_red"
  | "highlighter_green";

export type InkInputMode = "pen_and_touch" | "stylus_only";

export type InkPoint = [number, number, number]; // [xNorm, yNorm, pressure] in 0..1

export interface InkStroke {
  id: string;
  tool: StrokeTool;
  points: InkPoint[];
  createdAt: number;
}

export interface BoardingSheetAnnotations {
  sheetKey: string;
  updatedAt: string;
  strokesByCell: Record<string, InkStroke[]>; // keys: "header" | "seat:1" .. "seat:15"
  checkedSeats: Record<string, boolean>; // keys: seat label "1" .. "15"
}

export interface SeatDiffAlert {
  seatLabel: string;
  kind: "new_booking" | "seat_changed" | "info_updated";
  label: string;
  detail?: string;
  fingerprint: string;
}
