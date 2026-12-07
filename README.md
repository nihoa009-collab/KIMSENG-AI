# KS BOT — Unified Auto-Detect Booking Workspace

KS BOT is a local Next.js automation dashboard for **Kimseng Express** (`https://admin.kimsengexpress.com`) and **BookMeBus** (`https://kimsengexpress.bookmebus.com`).

Paste any supported booking message into the single **Input Booking Information** box and press **`Enter`** (`Ctrl+Enter` for a new line)—KS BOT automatically detects the input format, routes it to the target portal, executes via fast direct REST API calls (`~1–2s` in headless mode) or visible Playwright Chromium, and displays live transactions and conflict details.

> **Pending / Next Tasks:**
> - **Driver-Friendly Ticket Printing (Active — Awaiting Preferences):** Inspected BookMeBus receipt printing (`/en/admin/reservation_printings/:id`); awaiting confirmation on printer/paper size (80mm/58mm thermal vs. A4/A5), preferred approach (KS BOT built-in Driver Print, Chrome/Edge extension, or both), and required large/bold fields.
> - **BookMeBus Departure List / Seat-Grid Features (API Discovered & Verified):** Exact UI path and JSON endpoints are now documented below—ready to build BookMeBus occupied-seat conflict info, an in-app seat grid, or 1-click full-van Driver Sheets.
> - **Kimseng Live Table Improvements (Identified):** Increase `fetchLiveTransactions` row limit above `30` individual seat rows (so 14–15 seat van bookings don't push recent 1–2 seat bookings off the list), show `bookingNo` in the success banner, and keep live refresh aligned.
> - **Khmer `SLY` Booking Support (Deferred):** See [`TODO.md`](./TODO.md) for message samples, open business-rule questions, and the cross-device continuation checklist.

---

## Tech Stack

- **Framework:** Next.js `16.4.6` (App Router, Turbopack, `cacheComponents: true`, `partialPrefetching: true`)
- **UI:** React `19.3.0`, TypeScript, Tailwind CSS v4
- **Browser Automation:** Playwright `1.65.1` (Chromium) + direct REST API clients

---

## Setup & Run on Any Device

1. **Prerequisites**
   - Node.js (v20+ recommended; tested on `v26.14.0`) and npm

2. **Install dependencies & Playwright Chromium**
   ```bash
   npm install
   npx playwright install chromium
   ```
   *(On Windows PowerShell where script execution policy blocks `.ps1`, use `npm.cmd` and `npx.cmd`.)*

3. **Start the development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

4. **Connect Portal Sessions (First Run per Device)**
   - `.playwright-auth/` and `data/` are excluded in `.gitignore` so credentials and local queue files stay on each machine.
   - Click **Kimseng: Login** (`admin.kimsengexpress.com`) and **BookMeBus: Login** (`kimsengexpress.bookmebus.com`) in the dashboard header to save local credentials/sessions for automatic re-login.
   - Note: `https://kimsengexpress.bookmebus.com/` redirects to `/en/transit/pages` ("Coming Soon"); the BookMeBus admin login page is `https://kimsengexpress.bookmebus.com/en/admin/sessions/new` (redirected from `/admin`).

---

## Implemented Features & Rules

### 1. Single Unified Auto-Detect Input (`src/lib/input-detector.ts`, `src/components/unified-dashboard.tsx`)
No manual portal switcher or format selector is needed. Pasting single, multi-block, or mixed text automatically classifies each block:

| Input Format | Detected Route / Agency Rules | Target Portal |
|---|---|---|
| **Telegram Booking** (`--- [NEW BOOKING FROM ] ---`, `<Departure>`, `<Seat Number>`) | Extracts **only** Route, Date (`DD-MM-YYYY`), Departure Time (`hh:mm AM/PM`), and Seat(s); uses Kimseng defaults | **Kimseng Express** |
| **BookMeBus Reservation Detail** (`Reservation No....`, `Direction`, `Departure date`, `Departure time`, `Seat(s)` e.g. `VIP VAN (8)`) | Extracts **only** Route, Date (`DD-MM-YYYY`), Departure Time (`hh:mm AM/PM`), and Seat(s) (`"8"`); uses Kimseng defaults | **Kimseng Express** |
| **Kimseng Ticket** (`Transaction ID` / `Ticket ID`, `Direction`, `Departure`, `Time`, `Seat Number`, `Channel:`, `By:`, `Tel:`) | `By: 12go Integration` → Agency **SUNWAY** (`8134`), Description `SUNWAY <Ticket ID>`; `By: SIMA EXPRESS` → Agency **SIMA** (`7599`), Description `SIMA <Ticket ID>`; `Channel: Kimseng - WEB` → Agency **WEB KS** (`8135`), Description `WEB <Ticket ID>` | **BookMeBus** |

### 2. Execution Controls & Shortcuts
- **Execute Task** primary button:
  - **`Enter`** inside the input textarea immediately parses and executes the detected task(s).
  - **`Ctrl+Enter`** (`Cmd+Enter` on macOS) inserts a newline at the cursor without submitting.
- **Dry Run (Check Seats Only):** Checks schedules and seat availability without submitting any real ticket or hold.
- **Show Browser Window:** Unchecked = ultra-fast REST API execution (`~1–2s`); Checked = launches/reuses visible Playwright Chromium.

### 3. Kimseng Occupied Seat & Rejection Feedback (`src/lib/kimseng-bot.ts`, `src/components/booking-card.tsx`)
Whenever a Kimseng booking hits an already-booked seat, a sold-out schedule, or a booking rejection, KS BOT inspects `GET /api/booking/v1/{bookingId}` (`creator` + `passenger.phoneNumber`) and displays the holder inside **Occupied Seat Info**:
- `Created By: 12go Integration` → **`SUNWAY`** + passenger phone number (with Copy button)
- `Created By: SIMA EXPRESS` → **`Sima`** + passenger phone number (with Copy button)
- `Created By: Kimseng Express` → **`Kimseng`** only (no phone number displayed)

### 4. BookMeBus Phone Handling (`src/lib/bookmebus-parser.ts`, `src/lib/bookmebus-bot.ts`)
- Selects `Ticket type = Agency` (`SUNWAY` or `SIMA`) and sets Description (`SUNWAY KS...` / `SIMA KS...`).
- **Cambodia numbers** (`+855...`, `0...`) are filled directly into Mobile number and held.
- **Foreign numbers** (non-`+855`) initially hold using **`012786000`**, then immediately update the held ticket's phone number to the customer's original international number.

### 5. Live Activity & Persistent History Controls
- **Kimseng Live**, **BookMeBus Live**, and merged **Booking Queue** tabs.
- Persistent **Clear History** / **Restore All** backed by local JSON stores in `data/` (survives reloads without deleting portal data).

---

## Project Structure

- **Core Parsers & Auto-Detector**
  - `src/lib/input-detector.ts` — Splits & classifies Telegram, Reservation Detail, and 12go/SIMA Ticket blocks
  - `src/lib/parser.ts` — Kimseng Express parser (Telegram + Reservation Detail)
  - `src/lib/bookmebus-parser.ts` — BookMeBus ticket parser & Cambodia/foreign phone classifier
- **Automation Engines**
  - `src/lib/kimseng-bot.ts` — Kimseng REST API + Playwright automation & occupied-seat booker inspector
  - `src/lib/bookmebus-bot.ts` — BookMeBus REST API + Playwright Hold + foreign-phone Edit automation
- **Constants & Types**
  - `src/constants/routes.ts`, `src/types/booking.ts` — Kimseng locations (`from`/`to` IDs) and queue/conflict types
  - `src/constants/bookmebus.ts`, `src/types/bookmebus.ts` — BookMeBus locations, agency IDs (`SUNWAY` `8134`, `SIMA` `7599`), and queue types
- **Local Persistence Stores (`data/`)**
  - `src/lib/store.ts` — Kimseng queue & live transaction clear state
  - `src/lib/bookmebus-store.ts` — BookMeBus queue & live reservation clear state
- **API Routes**
  - `/api/bookings`, `/api/bookings/[id]`, `/api/bookings/[id]/execute`, `/api/auth/kimseng`, `/api/transactions`
  - `/api/bookmebus/bookings`, `/api/bookmebus/bookings/[id]`, `/api/bookmebus/bookings/[id]/execute`, `/api/bookmebus/auth`, `/api/bookmebus/transactions`
- **UI Components**
  - `src/app/page.tsx` & `src/components/portal-shell.tsx` — Entry shell & Suspense data loader
  - `src/components/unified-dashboard.tsx` — Unified auto-detect input workspace, header auth pills, merged queue, and live tabs
  - `src/components/booking-card.tsx` & `src/components/bookmebus-card.tsx` — Queue item cards, inline editors, and Occupied Seat Info panel
  - `src/components/transaction-list.tsx` & `src/components/bookmebus-transaction-list.tsx` — Live portal transaction lists

---

## Portal Investigation Findings (2026-12-05)

### BookMeBus Departure List / 15-Seat Passenger Grid (Verified)
- **Admin UI Location:** **Sell Tickets** (`https://kimsengexpress.bookmebus.com/en/admin/sell_tickets?cur_code=usd`) → open a trip's action menu → **Departure List** (`showDepartureListModal()`, next to **Pick Up List**; print/export route: `/en/admin/reservation_departure_lists?cur_code=usd`).
- **Live JSON API (accessible with KS BOT's saved BookMeBus session):**
  1. `GET /admin/lite_trip_availabilities.json?on_date=DD-MM-YYYY&origin_id=<id>&destination_id=<id>&cur_code=usd&round_trip=false` → returns `trip_id`, `from_stop_id`, and `to_stop_id`.
  2. `GET /admin/seat_layouts.json?trip_id=<id>&from_stop_id=<id>&to_stop_id=<id>&on_date=YYYY-MM-DD&show_all_stops=true&trip_check_in=1` → returns the 2D seat grid under `attributes.layouts[from_stop_id]["VIP VAN"]` (`label`, `status` `0=BLANK`/`1=paid`/`2=on_hold`, `reservation_status`, `reservation_number`, `reservation_token`, `related_seats`, `name`, `gender`, `readable_nationality`, `contact_phone`, `contact_email`, `reservation_issuer`, `reservation_ticket_type`, `reservation_agency_name`, `reference_code`, `reservation_is_request_pickup`, `reservation_pickup_address`, `reservation_pickup_note`, `reservation_description`, `reservation_journey_code`, `reservation_created_at`, `fare`, `amount`) plus vehicle check-in metadata under `attributes.trip_check_in` (`plate_number`, `state`).

### BookMeBus Print Receipt Inspection
- Inspected `/en/admin/reservation_printings/:id` and confirmed two causes of small/missing driver info: tiny CSS classes (`receipt-label-sm-en` / `receipt-label-md-en`) and the reservation `Description` field not being displayed prominently.
- Proposed 3 implementation options to eliminate handwriting:
  1. **KS BOT Built-in Driver Print** (1-click single ticket with large bold Khmer+English fields + optional quick-edit note + whole-van Driver Sheet from Departure List JSON).
  2. **Local Chrome/Edge Extension** injecting a large bold `Description` / Pickup box and enlarged `@media print` CSS directly onto `/en/admin/reservation_printings/*`.
  3. **Both** (extension for ad-hoc counter tickets + KS BOT for full-van Driver Manifests).

### Kimseng Live Table & Multi-Seat Verification
- Verified KS BOT multi-seat bookings only book the requested seats (not full vans).
- Identified why **Kimseng Live** can appear to hide recent bookings: `fetchLiveTransactions(30)` (`src/lib/kimseng-bot.ts`, called by `src/app/api/transactions/route.ts`) requests `limit=30` **individual seat rows** from `/api/booking/v1/list` (so two 14–15 seat bookings fill all 30 rows), and the success banner in `src/components/unified-dashboard.tsx` renders before `refreshKsTransactions(true)` finishes updating the table.

---

## Current Session Status (2026-12-06)

- **Local Dev Server:** Running on Windows via `npm.cmd run dev` (`Next.js 16.4.6` / Turbopack at `http://localhost:3000`).
- **BookMeBus Departure List / Seat-Grid Investigation:** Completed (`2026-12-05`) — exact UI path and `/admin/seat_layouts.json?...&trip_check_in=1` API schema verified against live data.
- **Driver-Friendly Ticket Printing:** Receipt template analyzed (`2026-12-05`); awaiting confirmation of printer/paper size, preferred option (1, 2, or 3), and required big/bold fields before implementation.
- **Kimseng Live Improvements:** Root-caused (`limit=30` seat-row cap and banner/refresh ordering); ready to implement when requested.
- **Khmer `SLY` Support ([`TODO.md`](./TODO.md)):** Still deferred pending confirmation of target portal(s), auto-seat selection, and agency/description/note rules.
- **Codebase Status:** No `src/` code files have changed since `2026-12-03`; all implemented features documented above remain current.
