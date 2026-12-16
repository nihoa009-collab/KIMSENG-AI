import { BOOKMEBUS_BASE_URL } from "@/constants/bookmebus";
import type {
  BoardingGridResponse,
  BoardingSeatData,
  BoardingSeatStatus,
  BoardingTripOption,
} from "@/types/boarding";

export const DEMO_SHEET_KEY = "demo:2026-12-10:1:6:1530";

function buildFingerprint(
  seat: Pick<
    BoardingSeatData,
    | "status"
    | "reservationNumber"
    | "passengerName"
    | "phone"
    | "description"
    | "pickupAddress"
    | "pickupNote"
    | "reservationStatusText"
  >
): string {
  return [
    seat.status,
    seat.reservationNumber,
    seat.passengerName,
    seat.phone,
    seat.description,
    seat.pickupAddress,
    seat.pickupNote,
    seat.reservationStatusText,
  ].join("|");
}

function makeSeat(
  label: string,
  rowIndex: number,
  colIndex: number,
  overrides: Partial<BoardingSeatData> & { status?: BoardingSeatStatus } = {}
): BoardingSeatData {
  const status = overrides.status ?? "paid";
  const reservationNumber = overrides.reservationNumber ?? "";
  const seat: BoardingSeatData = {
    label,
    rowIndex,
    colIndex,
    status,
    rawStatus: status === "blank" ? 0 : status === "on_hold" ? 2 : 1,
    reservationNumber,
    reservationBadgeCode: overrides.reservationBadgeCode ?? "",
    channelBadge:
      status === "blank"
        ? ""
        : overrides.channelBadge ??
          (/online/i.test(overrides.ticketType ?? "")
            ? "Online"
            : /agency/i.test(overrides.ticketType ?? "")
              ? "Agency"
              : "Direct"),
    bmbLegBadge: status === "blank" ? "" : overrides.bmbLegBadge ?? "Direct",
    referenceCode: overrides.referenceCode ?? "",
    isRequestPickup: overrides.isRequestPickup ?? false,
    fare: overrides.fare ?? (status === "blank" ? "" : "12.0"),
    amount: overrides.amount ?? (status === "blank" ? "" : "12.0"),
    reservationUrl: reservationNumber
      ? `${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd&query_param=${encodeURIComponent(
          reservationNumber
        )}`
      : "",
    passengerName: overrides.passengerName ?? "",
    gender: overrides.gender ?? "",
    nationality: overrides.nationality ?? "",
    phone: overrides.phone ?? "",
    secondaryPhone: overrides.secondaryPhone ?? "",
    email: overrides.email ?? "",
    issuer: overrides.issuer ?? "",
    createdAt: overrides.createdAt ?? "",
    ticketType: overrides.ticketType ?? "",
    description: overrides.description ?? "",
    pickupAddress: overrides.pickupAddress ?? "",
    pickupNote: overrides.pickupNote ?? "",
    direction: overrides.direction ?? (status === "blank" ? "" : "PNH - KP"),
    reservationStatusText:
      overrides.reservationStatusText ??
      (status === "blank" ? "" : status === "on_hold" ? "on_hold" : "paid"),
    relatedSeats: overrides.relatedSeats ?? "",
    fingerprint: "",
  };
  seat.fingerprint = buildFingerprint(seat);
  return seat;
}

export function createDemoBoardingGrid(): BoardingGridResponse {
  const trip0330: BoardingTripOption = {
    tripId: 1530,
    fromStopId: 1,
    toStopId: 6,
    departureTime: "03:30 PM",
    vehicleName: "VIP VAN",
    departureOver: false,
    serviceAvailable: true,
  };

  const cells: Array<Array<BoardingSeatData | null>> = [
    [
      null,
      null,
      makeSeat("1", 0, 2, {
        reservationNumber: "20992006",
        reservationBadgeCode: "20992006-F-F",
        passengerName: "លីហ្សា",
        phone: "855967113975",
        email: "ahlyza368lz@icloud.com",
        issuer: "redbus_kimseng_agency",
        createdAt: "10/12/2026, 11:52 AM",
        ticketType: "agency (Redbus API)",
        description: "តេរួច",
      }),
      makeSeat("2", 0, 3, { status: "blank" }),
    ],
    [
      makeSeat("3", 1, 0, {
        reservationNumber: "20992699",
        reservationBadgeCode: "20992699-K-M",
        passengerName: "Visal",
        phone: "85561321648",
        createdAt: "10/12/2026, 02:40 PM",
        ticketType: "online_booking",
        description: "មកដល់",
      }),
      makeSeat("4", 1, 1, {
        reservationNumber: "20986029",
        reservationBadgeCode: "20986029-K-M",
        phone: "+855973046392",
        issuer: "mary_kimseng",
        createdAt: "09/12/2026, 09:20 AM",
        ticketType: "agency_retail",
        description:
          "(SR-PP-KP) SR-PP 8,20Am Seat 4,5 លុយផ្ញើតាមតៃកុងឡានបងសំបូរ 56000R (check)",
      }),
      makeSeat("5", 1, 2, {
        reservationNumber: "20986029",
        reservationBadgeCode: "20986029-K-M",
        phone: "+855973046392",
        issuer: "mary_kimseng",
        createdAt: "09/12/2026, 09:20 AM",
        ticketType: "agency_retail",
        description:
          "(SR-PP-KP) SR-PP 8,20Am Seat 4,5 លុយផ្ញើតាមតៃកុងឡានបងសំបូរ 56000R (check)",
      }),
      null,
    ],
    [
      makeSeat("6", 2, 0, {
        reservationNumber: "20991921",
        reservationBadgeCode: "20991921-K-M",
        passengerName: "Maneath",
        phone: "+855978676433",
        createdAt: "10/12/2026, 11:35 AM",
        ticketType: "online_booking",
        description: "ចាំនៅ ABA គួរស្រូវ",
      }),
      makeSeat("7", 2, 1, {
        reservationNumber: "20991921",
        reservationBadgeCode: "20991921-K-M",
        passengerName: "Maneath",
        phone: "+855978676433",
        createdAt: "10/12/2026, 11:35 AM",
        ticketType: "online_booking",
        description: "ចាំនៅ ABA គួរស្រូវ",
      }),
      null,
      makeSeat("8", 2, 3, {
        reservationNumber: "20992599",
        reservationBadgeCode: "20992599-K-M",
        phone: "+85517905591",
        issuer: "lina_kimseng",
        createdAt: "10/12/2026, 02:10 PM",
        ticketType: "agency_retail",
        description: "សាខាសម្បត្តិ សំណាងមកលេនយកលុយ25000R មកដល់",
      }),
    ],
    [
      makeSeat("9", 3, 0, {
        reservationNumber: "20992310",
        reservationBadgeCode: "20992310-K-M",
        passengerName: "Leang",
        phone: "+85595880202",
        createdAt: "10/12/2026, 01:07 PM",
        ticketType: "online_booking",
      }),
      makeSeat("10", 3, 1, {
        reservationNumber: "20992758",
        reservationBadgeCode: "20992758-K-M",
        phone: "+85592565787",
        issuer: "lina_kimseng",
        createdAt: "10/12/2026, 02:55 PM",
        ticketType: "agency_retail",
      }),
      null,
      makeSeat("11", 3, 3, {
        reservationNumber: "20988927",
        reservationBadgeCode: "20988927-K-F",
        passengerName: "Voleak",
        phone: "+855965052614",
        createdAt: "09/12/2026, 09:39 PM",
        ticketType: "online_booking",
      }),
    ],
    [
      makeSeat("12", 4, 0, {
        reservationNumber: "20992699",
        reservationBadgeCode: "20992699-K-M",
        passengerName: "Visal",
        phone: "85561321648",
        createdAt: "10/12/2026, 02:40 PM",
        ticketType: "online_booking",
        description: "មកដល់",
      }),
      makeSeat("13", 4, 1, { status: "blank" }),
      makeSeat("14", 4, 2, { status: "blank" }),
      makeSeat("15", 4, 3, {
        reservationNumber: "20992880",
        reservationBadgeCode: "20992880-K-F",
        passengerName: "Sa",
        phone: "+85512884419",
        createdAt: "10/12/2026, 03:05 PM",
        ticketType: "online_booking",
      }),
    ],
  ];

  return {
    ok: true,
    authenticated: true,
    originId: 1,
    destinationId: 6,
    originName: "Phnom Penh",
    destinationName: "Kampot",
    bookmebusDate: "10/12/2026",
    isoDate: "2026-12-10",
    trips: [trip0330],
    selectedTrip: trip0330,
    vehicleType: "VIP VAN",
    plateNumber: "2AB-8912 (Demo)",
    driverSummary: "បងម៉ាប់ (070213231)",
    checkInState: "boarding",
    rows: cells.length,
    cols: 4,
    cells,
    sellTicketsUrl: `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?origin=1&destination=6&on_date=10%2F12%2F2026&round_trip=false`,
    departureListUrl: `${BOOKMEBUS_BASE_URL}/en/admin/sell_tickets?origin=1&destination=6&on_date=10%2F12%2F2026&round_trip=false`,
    fetchedAt: "2026-12-10T15:20:00.000Z",
  };
}

const DEMO_INCOMING_SAMPLES: Array<{
  reservationNumber: string;
  badgeSuffix: string;
  passengerName: string;
  phone: string;
  issuer: string;
  ticketType: string;
  description: string;
  status: BoardingSeatStatus;
}> = [
  {
    reservationNumber: "20993104",
    badgeSuffix: "K-M",
    passengerName: "Sokha",
    phone: "+85512998877",
    issuer: "lina_kimseng",
    ticketType: "agency (SUNWAY)",
    description: "ចាំនៅស្ពានដែកចំការដូង • SUNWAY KS5521",
    status: "paid",
  },
  {
    reservationNumber: "20993118",
    badgeSuffix: "F-F",
    passengerName: "Emma Laurent",
    phone: "+33612445588",
    issuer: "online_booking",
    ticketType: "agency (SIMA)",
    description: "ចាំតេឡាហួសស្ពានដែក • SIMA KS5524",
    status: "on_hold",
  },
  {
    reservationNumber: "20993125",
    badgeSuffix: "K-F",
    passengerName: "Dara",
    phone: "+85589443322",
    issuer: "mary_kimseng",
    ticketType: "agency_retail",
    description: "មកដល់ • ខលទៅគាត់មុនផង",
    status: "paid",
  },
];

export function simulateDemoNewBooking(grid: BoardingGridResponse): BoardingGridResponse {
  const priorityOrder = ["13", "14", "2", "6"];
  let targetLabel: string | null = null;

  for (const preferred of priorityOrder) {
    const found = grid.cells
      .flat()
      .find((c) => c && c.label === preferred && c.status === "blank");
    if (found) {
      targetLabel = found.label;
      break;
    }
  }

  if (!targetLabel) {
    const anyBlank = grid.cells.flat().find((c) => c && c.status === "blank");
    targetLabel = anyBlank?.label ?? null;
  }

  if (!targetLabel) return grid;

  const existingBookedCount = grid.cells
    .flat()
    .filter((c) => c && c.status !== "blank").length;
  const sample = DEMO_INCOMING_SAMPLES[existingBookedCount % DEMO_INCOMING_SAMPLES.length];
  const nowStr = new Date().toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  return {
    ...grid,
    fetchedAt: new Date().toISOString(),
    cells: grid.cells.map((row) =>
      row.map((cell) => {
        if (!cell || cell.label !== targetLabel) return cell;
        return makeSeat(cell.label, cell.rowIndex, cell.colIndex, {
          status: sample.status,
          reservationNumber: sample.reservationNumber,
          reservationBadgeCode: `${sample.reservationNumber}-${sample.badgeSuffix}`,
          passengerName: sample.passengerName,
          phone: sample.phone,
          issuer: sample.issuer,
          createdAt: `10/12/2026, ${nowStr}`,
          ticketType: sample.ticketType,
          description: sample.description,
        });
      })
    ),
  };
}

export function simulateDemoUpdateSeat8(grid: BoardingGridResponse): BoardingGridResponse {
  return {
    ...grid,
    fetchedAt: new Date().toISOString(),
    cells: grid.cells.map((row) =>
      row.map((cell) => {
        if (!cell || cell.label !== "8" || cell.status === "blank") return cell;
        const nextDesc = cell.description.includes("តេរួច")
          ? `${cell.description} (ឡើងឡាន OK)`
          : `${cell.description} • តេរួច (បានបង់ 25000R)`;
        return makeSeat(cell.label, cell.rowIndex, cell.colIndex, {
          ...cell,
          description: nextDesc,
        });
      })
    ),
  };
}

export function simulateDemoCancelSeat6(grid: BoardingGridResponse): BoardingGridResponse {
  return {
    ...grid,
    fetchedAt: new Date().toISOString(),
    cells: grid.cells.map((row) =>
      row.map((cell) => {
        if (!cell || cell.label !== "6") return cell;
        return makeSeat(cell.label, cell.rowIndex, cell.colIndex, { status: "blank" });
      })
    ),
  };
}
