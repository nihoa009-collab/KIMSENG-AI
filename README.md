# KS AI — Unified Auto-Detect Booking Workspace

KS AI is a Next.js automation dashboard (deployed on Vercel `sin1` with Neon Postgres or local JSON fallback) for **Kimseng Express** (`https://admin.kimsengexpress.com`) and **BookMeBus** (`https://kimsengexpress.bookmebus.com`).

Paste any supported booking message into the single **Input Booking Information** box and press **`Enter`** (`Ctrl+Enter` for a new line)—KS AI automatically detects the input format, routes it to the target portal, executes via fast direct REST API calls (`~1–2s` in headless mode) or visible Playwright Chromium, isolates login sessions per staff browser (`ks_device_id` cookie), and displays live transactions and conflict details.

> **Pending / Next Tasks:**
> - **BookMeBus Departure List / Seat-Grid (Core Implemented):** Live 15-seat **Boarding List** (`/boarding` + header toggle + **BookMeBus Live** row launchers) with full original Departure List details, **3 Views (`🚐 Modern Grid`, `📄 BMB Original`, `📋 Table (1–15)`)**, auto-fetched Driver info, synced Driver/Plate/Trip notes, and 1-click BookMeBus-format **A4 Print** is live; optional next enhancements include BookMeBus occupied-seat conflict info inside booking cards.
> - **Kimseng Live Table Improvements (Identified):** Increase `fetchLiveTransactions` row limit above `30` individual seat rows (so 14–15 seat van bookings don't push recent 1–2 seat bookings off the list), show `bookingNo` in the success banner, and keep live refresh aligned.
> - **Khmer `SLY` Booking Support (Deferred):** Pending confirmation of target portal(s), auto-seat selection, and agency/description/note rules.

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
| **Kimseng Ticket** (`Transaction ID` / `Ticket ID`, `Direction`, `Departure`, `Time`, `Seat Number`, `Channel:`, `By:`, `Tel:`) | `By: 12go Integration` → Agency **SUNWAY** (`8134`), Description `SUNWAY <Ticket ID>`; `By: SIMA EXPRESS` → Agency **SIMA** (`7599`), Description `SIMA <Ticket ID>`; `By: Memotechs Integration` → Agency **WOW NOW** (`8136`), Description `WOW NOW <Ticket ID>`; `Channel: Kimseng - WEB` → Agency **WEB KS** (`8135`), Description `WEB <Ticket ID>` | **BookMeBus** |
| **redBus Notification** (`New Ticket Booked on redBus`, `Phone:`, `PNR:`) | Extracts `PNR` and client `Phone` (ignoring `Boarding Point Contact`), looks up bare numeric `<PNR>` on BookMeBus (without `R-`, since BookMeBus search does not match the `R-` prefix), and updates `contact_phone` via 3 direct HTTP calls (`~1.5s`) | **BookMeBus (Edit Phone)** |

### 2. Header Layout, Execution Controls & Shortcuts
- **Streamlined 2-Tier Header (`src/components/unified-dashboard.tsx`):**
  - Top row: `KS AI` + `Auto-Detect Booking Workspace` + subtitle on the left, with **`Kimseng`** stacked directly above **`BookMeBus`** login/switch cards in the top-right corner (matching widths, right-aligned `Switch`/`Login` buttons).
  - Bottom strip: **`Boarding List`** toggle on the left, **`Neon DB` storage meter + `Prune`** on the right.
  - Removed **`Show Browser Window`**, **`Dry Run (Check Seats Only)`**, **`Print Extension`**, and **`🔊 Lobby Voice`** from the main header — bookings now always execute live via fast headless REST API calls (`~1–2s`), while **Lobby Voice** remains reachable via the **`🔊 Announce`** shortcut inside the **Boarding List**.
- **Execute Task** primary button:
  - **`Enter`** inside the input textarea immediately parses and executes the detected task(s).
  - **`Ctrl+Enter`** (`Cmd+Enter` on macOS) inserts a newline at the cursor without submitting.

### 3. Kimseng Occupied Seat & Rejection Feedback (`src/lib/kimseng-bot.ts`, `src/components/booking-card.tsx`)
Whenever a Kimseng booking hits an already-booked seat, a sold-out schedule, or a booking rejection, KS BOT inspects `GET /api/booking/v1/{bookingId}` (`creator` + `passenger.phoneNumber`) and displays the holder inside **Occupied Seat Info**:
- `Created By: 12go Integration` → **`SUNWAY`** + passenger phone number (with Copy button)
- `Created By: SIMA EXPRESS` → **`Sima`** + passenger phone number (with Copy button)
- `Created By: Memotechs Integration` → **`WOW NOW`** + passenger phone number (with Copy button)
- `Created By: Kimseng Express` → **`Kimseng`** only (no phone number displayed)

### 4. BookMeBus Phone Handling (`src/lib/bookmebus-parser.ts`, `src/lib/bookmebus-bot.ts`)
- Selects `Ticket type = Agency` (`SUNWAY`, `SIMA`, `WOW NOW`, or `WEB KS`) and sets Description (`SUNWAY KS...` / `SIMA KS...` / `WOW NOW KS...` / `WEB KS...`).
- **Cambodia numbers** (`+855...`, `0...`) are filled directly into Mobile number and held.
- **Foreign numbers** (non-`+855`) initially hold using **`012786000`**, then immediately update the held ticket's phone number to the customer's original international number.
- **redBus Phone Update (`taskType: "edit_phone"`):** Searches bare numeric `<PNR>` (without `R-`, since BookMeBus search requires digits only), preserves existing reservation fields (`description`, `email`, `secondary_contact_phone`, `pickup_*`, `departure_time`), updates `contact_phone` to the client's number, and submits in 3 direct HTTP calls (`~1.5s`, live-verified end-to-end with `contact_phone` persistence check).

### 5. Live Activity, Persistent History & Multi-Staff Team Storage
- **Kimseng Live**, **BookMeBus Live**, and merged **Booking Queue** tabs.
- **Direct Portal Departure Links:** Every row across **Kimseng Live**, **BookMeBus Live**, and **Booking Queue** cards (confirmed, held, cancelled, conflict, failed, or queued) includes clickable departure times and **Open on Kimseng ↗** / **Open on BookMeBus ↗** links (plus **Open Reservation ↗** when available) to inspect that route and departure date directly.
- Persistent **Clear History** / **Restore All** backed by **Neon Postgres** when `DATABASE_URL`/`POSTGRES_URL` is configured (with automatic hourly pruning to stay within the **1 GB / 1,024 MB** free tier; see [`DEPLOY_VERCEL.md`](./DEPLOY_VERCEL.md)), or local JSON stores in `data/` when running without Postgres.
- **Per-Device Session Isolation (`src/lib/device-session.ts`):** Each staff browser gets an `HttpOnly` `ks_device_id` cookie isolating its own Kimseng Express and BookMeBus login sessions in `ks_app_state`.

### 6. 80mm Driver Ticket Print & Khmer Description Helper (`chrome-extension/` v1.2.13)
- **Chrome / Edge Extension (`chrome-extension/`):**
  - Runs 100% locally in Chrome/Edge (`manifest_version: 3`, `v1.2.13`): `driver-print.js` runs strictly on `https://kimsengexpress.bookmebus.com/*`, while `styles.css` and `description-autocomplete.js` now run on `https://kimsengexpress.bookmebus.com/*`, `https://kimseng-ai.vercel.app/*`, `http://localhost/*`, and `http://127.0.0.1/*` (with `data-ks-desc-inline="true"` preventing duplicate floating overlays inside KS AI's inline modal panel).
  - **Chrome Web Store Packaging & Publishing (`npm run build:cws`):** Runs [`scripts/build-cws-package.mjs`](./scripts/build-cws-package.mjs) to generate `chrome-extension/icon{16,48,128}.png`, store artwork (`icon-128x128.png`, `screenshot-1280x800.jpg`, `promo-tile-440x280.jpg`), and a root-level CWS upload archive in `chrome-store-assets/` (`KS-Driver-Print-Extension-v1.2.13-cws.zip`), paired with the updated public Privacy Policy route at `/privacy`. Approved and published on the Chrome Web Store as **`Published - unlisted`** (Extension ID: `cobpaekkkfdokaggndeikifccdljphhn`). Teammates switching from **Load unpacked** should remove the old unpacked copy in `chrome://extensions` before installing from the Chrome Web Store link so only the auto-updating store extension runs (all custom suggestion words remain preserved in browser `localStorage`).
  - **Self-Serve Team Installer on Vercel (`Print Extension` header button → `/api/extension/download`):** Teammates can click **Save Extension Folder (No Unzip)** (uses Chrome/Edge's File System Access API to write the `KS-Driver-Print-Extension` folder directly with zero extraction) or **Download ZIP**, then **Load unpacked** in `chrome://extensions`.
  - **Two-Part Editable Khmer Wait Words Helper (`description-autocomplete.js`):** Focusing or clicking BookMeBus's **Description** box (`sell_tickets` / `reservations`) opens a floating overlay directly below it (and closes reliably when clicking outside, pressing `Esc`, or clicking `×`). Both sections are synced with the Driver Print inline panel and support full user CRUD persisted in `localStorage`:
    1. **Top Blue Section (Pinned Quick Tags, `ks_desc_pinned_tags_v1`):** Starts with 14 quick tags (`មកដល់`, `តេរួច`, `យកលុយ`, `Pickup`, `Code:`, `Onederz`, `តេអត់ចូល`, `លេខជាប់រវល់`, `តេចុចបិទ`, `ទៅមុន`, `យឺតម៉ោង`, `កក់ខុសទិសដៅ`, `កក់ខុសម៉ោង`, `យក`) and supports user add (`+` / `+ Add Word` with `Top Tag (Blue)` switcher), inline edit (`Edit` → `✎`), and delete (`×`).
    2. **Bottom Gray Section (Waiting Phrases & Notes, `ks_desc_phrases_v1`, `ks_desc_deleted_phrases_v1`):** Live Khmer/keyword search (`Tab` autocomplete, `↑`/`↓` cycling), `+ Save Box`, `+ Add Word` (`Bottom Phrase (Gray)`), inline edit (`Edit` → `✎`) for both phrase text and keywords, persistent delete (`×`, including built-in defaults and Driver Print presets), and a two-click `Reset` → `Confirm?` button to restore defaults while preserving custom phrases.
  - **Single-click** BookMeBus's original **Print** button → prints the unmodified BookMeBus receipt normally.
  - **Double-click** BookMeBus's original **Print** button → opens the **80mm Driver Print** customization modal before Chrome's native print dialog.
  - Default font size **`16px`** (switchable to `20px` or `24px`, persisted per browser in `localStorage` under `ks_driver_print_font_size_v2`).
  - Bold **Driver Phone + Khmer Wait Location** box placed **directly above `Thank you!`** (with zero HTML/CSS top margin above the logo and the QR code removed to save thermal paper).
  - **Strict Linked Wait-Location Detection (`extractLinkedWaitLocations` in `chrome-extension/driver-print.js` & `src/lib/driver-print.ts`):** Auto-detects Cambodian/embedded phone numbers into the dedicated phone line and extracts **only** contiguous (space-free) phrases linked directly to **`ចាំ`**, **`ចង់ចាំ`**, or **`ឡើងនៅ`**, ignoring surrounding text separated by spaces before or after (and returning empty when none of those linked markers exist). Embeds the same two-part editable **Khmer Wait Words** suggestion panel directly inside the modal and renders a live `302px` receipt preview.

### 7. Live Printable Boarding Sheet — 3 Views (`Modern Grid`, `BMB Original`, `15-Row Table`) & A4 Print (`/boarding`, `src/components/boarding-workspace.tsx`)
- **Multiple Launch Paths:**
  - Standalone route at `/boarding` (`src/app/boarding/page.tsx`) supporting query params (`origin`, `destination`, `date`, `time`, `tripId`).
  - Embedded **Boarding List** toggle button in the KS AI header (`src/components/unified-dashboard.tsx`), **Boarding List →** row launcher on **BookMeBus Live** transactions (`src/components/bookmebus-transaction-list.tsx`), and a streamlined live-only Boarding toolbar (`🚐 Modern Grid` | `📄 BMB Original` | `📋 Table (1–15)`, **`🔊 Announce`**, **`🖨 Print A4`**).
- **3 View Modes (`🚐 Modern Grid` | `📄 BMB Original` | `📋 Table (1–15)`):**
  - **`🚐 Modern Grid` (Default):** Rounded seat cards with colored `Online` / `Agency` / `Direct` `channelBadge`, opaque `bg-emerald-50` checked-seat highlight (immune to dark-mode bleed), cream Description box, blue `📍` Pickup box, `PAID` / `ON_HOLD` status pill, top Tally bar, synced Plate / Driver / Trip Remark inputs placed **below** the seat grid, merged Khmer Driver Cabin (**`តៃកុងឡាន`**, `lg:col-span-2` with steering-wheel icon + live driver/plate badge), and linked Walking Corridor (**`ទ្វារ • ផ្លូវដើរ`** doorway + `lg:row-span-2` **`ផ្លូវដើរ`** center walkway via `computeModernEmptySlotMap`).
  - **`📄 BMB Original`:** Pure white BookMeBus paper Departure List interface with centered Route / `Plate Number:` / `Driver:`, `Live Boarding Tallies` above the grid and synced Quick Overrides **below** the grid, always-expanded full passenger info, `Bus station:` + `VIP VAN` + Departure Time bar, joined 1px `#dddddd` 4-column grid with `#f5f5f5` empty Driver/Aisle cells, cyan `Direct`/`Transfer` (`bmbLegBadge`) + `Pickup` pills, and **bold** values for **`Ticket type`**, **`Description`**, and **`Status`** (`paid`).
  - **`📋 Table (1–15)`:** Sequential 15-row manifest table.
  - **Readability Update (+30% Text, Bold Fields & Khmer OS Battambang):** Seat-card/table text is ~30% larger (`10px`→`13px`, `11px`→`14px`, `12px`→`15.5px`, `14px`→`18px`) across `Modern Grid`, `Table (1–15)`, and `BMB Original` (cards `min-h-[255px]`; `Print A4` sizing unchanged). The `Modern Grid` seat cards were then trimmed by ~7% (`18px`→`17px`, `15.5px`→`14.5px`, `15px`→`14px`, `14px`→`13px`, `13.5px`→`12.5px`, `13px`→`12px`). The header, view switcher, controls bar, status badges, tally bar, and Plate / Driver / Remark inputs were kept at their original compact sizes (`max-w-[1440px]`).
  - **Responsive Phone / Tablet View (`< lg`, 1024px) for `🚐 Modern Grid`:** The same 4-column van map is kept on every screen (`grid-cols-4`) with `តៃកុងឡាន`, `ទ្វារ • ផ្លូវដើរ`, and `ផ្លូវដើរ` always visible. Each seat becomes a compact card (~112px tall) showing only: seat number, `PAID` / `HOLD`, status button, **customer name** (real English/Khmer names via `getDisplayCustomerName`, hiding generic `"Passenger"` placeholders), phone (`+855…` → `0…`), bold shortened ticket type + fare (`Retail • $12`, `Online • $12`, `Redbus API • $8`), issuer (without `_kimseng`), the Pickup note, and the **full** Description in Khmer OS Battambang. Desktop-only `Pay`/`Print` buttons are omitted on phone cards. Helpers: `getDisplayCustomerName`, `shortenPhone`, `compactTicketType`, `compactFare`, `compactIssuer` in `src/components/boarding-workspace.tsx`. **`Ticket type`** and **`Status`** (`PAID` / `ON_HOLD`) now render in bold (`font-bold` / `font-extrabold`) in all views, and the `Modern Grid` **Description** box uses **Khmer OS Battambang** (`"Khmer OS Battambang"` → self-hosted Google `Battambang` via `next/font/google`, `--font-battambang` in `src/app/layout.tsx`).
- **Auto-Fetched Driver Crew & Full BookMeBus Fields (`fetchBookMeBusBoardingGrid`):**
  - Extracts `driverSummary` (`Name (Phone)`) automatically from `attributes.trip_check_in.crews` alongside `plateNumber`, `channelBadge`, `bmbLegBadge`, `reservationBadgeCode`, `referenceCode`, `relatedSeats`, `passengerName`, primary + `secondaryPhone`, `email`, Phnom Penh formatted `Issued:` timestamp (`DD/MM/YYYY, hh:mm AM/PM`), `ticketType`, `fare`/`amount`, and untruncated `Pickup` + `Description`.
  - Polls live BookMeBus data every **3 seconds** (`LIVE_POLL_INTERVAL_MS = 3000`), sequentially (the next poll is scheduled only after the previous request finishes, so slow BookMeBus responses never overlap or arrive out of order; paused while the tab is hidden) and highlights real-time seat changes (`new_booking`, `seat_changed`, `info_updated`).
- **Synced Header Inputs, 3-Status Seat Check-In Menu & 1-Click BookMeBus-Format A4 Printing (`🖨 Print A4`):**
  - Eliminated the virtual stylus/ink drawing canvas (`boarding-ink-pad.tsx` removed) for clean native scrolling and text selection, replacing scratchpad handwriting with synced typed **Vehicle Plate No.**, **Driver Name & Phone**, and **Trip / Cash Remark** inputs positioned **below** the seat grid/table across `🚐 Modern Grid`, `📋 Table (1–15)`, and `📄 BMB Original` (while keeping live tallies above the seats and printing Plate/Driver/Remark at the top of **`🖨 Print A4`**).
  - **4-Status Seat Check-In Menu & Status-Synced Seat Number Colors (`SeatStatusMenu`, `seatStatuses`):** Tapping the **top-right tick/status button** (`✓` / `○` / `<---` / `✕`, `data-seat-status-trigger`) on any booked seat opens a vertical top-to-bottom Khmer menu with **`✓ បេន`** (emerald green — boarded at station), **`○ ឡើងតាមផ្លូវ`** (sky blue — en-route pickup), **`<--- ទៅមុន`** (amber/orange — departed early, directly above `មិនឃើញ`), **`✕ មិនឃើញ`** (rose red — missing/no-show), and **`↺ ដកចេញ`** (reset to unmarked). Scrolling or tapping elsewhere on a seat card/row does not open the menu (and dismisses it when open). The **Seat Number badge (`1`–`15`)** color automatically follows the selected check-in status (emerald green / sky blue / amber / rose red; unmarked = default blue) across **`🚐 Modern Grid`** (phone & desktop), **`📄 BMB Original`**, **`📋 Table (1–15)`**, `SeatDetailModal`, and **`🖨 Print A4`** (`[✓]` / `[○]` / `[<---]` / `[✕]`).
  - **Desktop-Only Bottom-Right `💳 Pay` & `🖨 Print` Buttons (`PaySeatConfirmModal`, `POST /api/bookmebus/boarding/pay`, `DriverPrintModal`):** Placed in the bottom-right corner next to `[ON_HOLD]` / `[PAID]` on desktop views (`🚐 Modern Grid` `lg:flex`, `📄 BMB Original`, `📋 Table (1–15)`, and `SeatDetailModal` on `lg:`+, keeping compact `< lg` phone cards untouched): **`ON_HOLD`** shows `[💳 Pay] [🖨 Print] [ON_HOLD] ↗`; **`PAID`** hides `Pay` and shows `[🖨 Print] [PAID] ↗`. **`💳 Pay`** opens a 1-click confirmation modal (with multi-seat sibling notice) calling BookMeBus's live `PUT /en/admin/reservation_payments/<token>?cur_code=usd` (with CSRF retry, session auto-relogin, optimistic `ON_HOLD` → `PAID` update across sibling seats, and Vercel Custom Metrics `boarding.reservation_paid` / `boarding.reservation_pay_duration_ms`). **`🖨 Print`** follows **Option A**: **single-click** immediately prints the unmodified 80mm BookMeBus receipt via hidden iframe (`print80mmReceiptHtml`); **double-click** opens **`DriverPrintModal`** (upgraded with the full two-part **Khmer Wait Words Suggestion Panel** `window.__ksKhmerSuggest.mountInlinePanel`, replacing the old 4-chip list). Clicking `Print` on an `ON_HOLD` ticket detects BookMeBus's `HTTP 302` (`requiresPayment: true`) and offers 1-click **`💳 Pay & Print 80mm`** / **`💳 Pay & Open Driver Print`**.
  - **Double-Click / Double-Tap Description → Floating Full-Info Editor + Khmer Wait Words Panel (`EditableSeatDescription`, `POST /api/bookmebus/boarding/description`):** Double-clicking (PC) or double-tapping (phone) any booked seat's **Description** — or single-tapping `+ Note` / `+ Add description` when empty — opens the floating **`SeatDetailModal`** (`max-w-2xl`) directly in edit mode with the Khmer OS Battambang `<textarea>` brought to the top (right below the check-in bar) and auto-focused above mobile keyboards, with full passenger/phone/pickup details visible below it. Right underneath the editor, KS AI mounts the built-in two-part **Khmer Wait Words Suggestion Panel** (`window.__ksKhmerSuggest.mountInlinePanel`, bundled via `public/ks-desc-autocomplete.js` + `src/app/globals.css` + `src/app/layout.tsx`) with top blue Quick Tags (`មកដល់`, `តេរួច`, `យកលុយ`, `Pickup`, `Code:`, etc.), bottom gray `ចាំ...` waiting phrases (`Tab` autocomplete, `↑`/`↓`), `+ Save Box`, `+ Add Word`, `Edit`, and `Reset` — working immediately on PC, phones, and tablets without needing the extension installed. `Enter` saves (`Shift+Enter` newline, `Esc` cancels), optimistically updates all seats sharing the reservation number with recomputed fingerprints, emits Vercel Custom Metrics (`boarding.description_updated`, `boarding.description_update_duration_ms`), and **falls back cleanly to `descriptionOverrides`** (`ks_app_state` under `boarding_sheet:<sheetKey>`, also printed in **`🖨 Print A4`**) whenever BookMeBus locks a departed/walk-in ticket (`HTTP 302` `"Sorry! Cannot edit this reservation!"`).
  - **Single-Tap / Single-Click Seat Number Full-Info Modal (`SeatNumberBadge` + `SeatDetailModal`):** Replaced the `~380ms` tap-and-hold gesture with a simple 1-tap / 1-click button on any blue seat number badge (`1`–`15`) across `🚐 Modern Grid` (phone & desktop), `📄 BMB Original`, and `📋 Table (1–15)` to immediately open **`SeatDetailModal`** with untruncated passenger & reservation details, **1-tap `📞 Call` & `Copy`** phone buttons, **Open on BookMeBus ↗**, interactive 3-status check-in bar, full **`📍 Pickup`** box, and editable **`Description`** (`✎ Edit` button + double-click/tap).
  - **`🖨 Print A4`** (`buildBoardingPrintHtml` + hidden iframe print) always prints a clean A4 portrait sheet in the white BookMeBus paper format (bold `Ticket type`, `Description`, and `Status`, matching Grid vs 15-row Table).
- **Persistence, 1-Month Calendar Archive, Custom Metrics & End-of-Month Auto-Erase (`GET /api/bookmebus/boarding`, `GET`/`PUT /api/bookmebus/boarding/notes`, `src/lib/boarding-store.ts`, `src/lib/db.ts`):**
  - Extended `NEON_FREE_LIMIT_BYTES` from `500 MB` to **`1 GB` (`1,024 MB`)** in `src/lib/db.ts` and the `Neon DB` meter in `src/components/unified-dashboard.tsx`.
  - Stores seat check-ins/notes + `descriptionOverrides` under `boarding_sheet:bmb:<YYYY-MM-DD>:<origin>:<dest>:<tripId>`, hash-cached seat-grid snapshots under `boarding_grid:bmb:...` (unchanged 3s polls perform **0 DB writes**; `mergeDepartedGridWithSnapshot` keeps departed/expired seats visible), daily trip schedules under `boarding_day_trips:bmb:...`, and 30-min full-day tomorrow route templates under `boarding_route_trips:bmb:...` — all inside existing `ks_app_state` `JSONB` (zero DDL changes).
  - Keeps every day (`01`–`31`) of the current Cambodia (`Asia/Phnom_Penh`) calendar month and automatically erases finished months (`< currentYearMonth`) via `pruneExpiredMonthlyBoardingStates()`.
  - Emits Vercel Custom Metrics `boarding.grid_loaded` / `boarding.grid_load_duration_ms` (`GET /api/bookmebus/boarding`), `boarding.notes_saved` / `boarding.notes_save_duration_ms`, and `boarding.description_updated` / `boarding.description_update_duration_ms`.

### 8. Bilingual Lobby Boarding Voice Announcer — Khmer + English (`🔊 Announce`, `src/components/voice-announce-workspace.tsx`)
- **Launch Path:** **`🔊 Announce`** 1-click trip launcher inside the **Live Passenger Boarding Sheet** (`src/components/boarding-workspace.tsx`). *(Removed the duplicate top-header `🔊 Lobby Voice` button in the streamlined header redesign.)*
- **Multi-Engine Natural Neural TTS + Broadcast PA Mastering:**
  - Supports **Google Gemini Neural TTS** (`gemini-2.5-flash-preview-tts` with `Kore` / `Aoede` / `Leda` / `Zephyr` / `Charon` / `Puck`, 24 kHz 16-bit WAV), **Microsoft Azure Neural Speech** (`km-KH-SreymomNeural` / `km-KH-PisethNeural` + `en-US-AvaMultilingualNeural`, 24 kHz 96 kbps MP3), **Vercel AI Gateway Speech** (`google/gemini-3.8-flash-tts`, `elevenlabs/eleven-multilingual-v2`, etc.), **Microsoft Edge Browser Natural Neural** auto-detection (`Sreymom` / `Piseth`), and an improved **PA-Boosted Standard** fallback.
  - Renders the full announcement (`1.5s` soft 3-note airport chime + `0.5s` pause + peak-normalized `Khmer` + `1.0s` pause + peak-normalized `English`) sample-accurately via `OfflineAudioContext` (`renderMasteredAnnouncementWav`) through a **Broadcast PA Mastering Chain** (`85 Hz` high-pass → `+3 dB` warmth → `+4.5 dB` 2.75 kHz presence EQ → `-0.9 dBFS` peak normalization → `4.5:1` compressor → **`PA Boost 165%` / `Loud Lobby 220%`** gain → brickwall limiter + `Math.tanh` soft-clipping) into a 24 kHz 16-bit `.wav` `Blob`.
  - Unlocks both Web Audio and `<audio>` synchronously inside the click gesture (`unlockAudioOnUserGesture`) before async TTS fetches, binds directly to an always-mounted **`<audio controls>` Mastered Audio Player** bar (with `Natural (1.0×)` / `Gentle (0.94×)` speed, `1×` / `2×` repeat, `⏹ Stop`, `⬇ Download Mastered WAV`, and a `📋 Copy URL for Edge / Chrome` helper for muted IDE preview panes).
- **3 Hospitality Presets & TTS Phonetics (`src/lib/voice-announce.ts`):** `Pre-Boarding Countdown` (`5/10/15/20 min` — Kimseng Express VIP hospitality, valuables, and restroom reminder), `Now Boarding`, and `Final Boarding Call`, with automatic Khmer route mapping (`VOICE_LOCATIONS`), hyphen-free phonetic plate pronunciation (`2AK 57-01` → `២ អេ ខេ, ៥៧, សូន្យ ១`), natural Khmer `:00` time phrasing, live BookMeBus trip/plate quick-fill, saved recent plate chips in `localStorage` (`ks_voice_recent_plates_v1` / `ks_voice_announce_prefs_v1`), and side-by-side editable Khmer/English script boxes.
- **Team-Synced Neural Setup & Server Endpoints (`GET`/`PUT /api/voice-announce/config`, `POST /api/voice-announce/tts`):** Stores API keys and preferred voice engine settings in Neon Postgres `ks_app_state` under `voice_announce_engine_config_v1` (`src/lib/voice-engine-config.ts`, masked hints only on read) with zero DDL changes, and emits Vercel Custom Metrics (`voice_announce.tts`, `voice_announce.tts.duration_ms` via `@vercel/functions`).

---

## Project Structure

- **Core Parsers & Auto-Detector**
  - `src/lib/input-detector.ts` — Splits & classifies Telegram, Reservation Detail, and 12go/SIMA Ticket blocks
  - `src/lib/parser.ts` — Kimseng Express parser (Telegram + Reservation Detail)
  - `src/lib/bookmebus-parser.ts` — BookMeBus ticket parser & Cambodia/foreign phone classifier
  - `src/lib/driver-print.ts` — Phone/Khmer wait-location extractor, QR removal, zero top margin, and Driver Box injector (above `Thank you!`)
  - `src/lib/voice-announce.ts` — Bilingual Khmer/English boarding script builder, Khmer route map (`VOICE_LOCATIONS`), and phonetic plate/time TTS formatter
- **Automation Engines & Session Infrastructure**
  - `src/lib/kimseng-bot.ts` — Kimseng REST API + Playwright automation & occupied-seat booker inspector
  - `src/lib/bookmebus-bot.ts` — BookMeBus REST API + Playwright Hold + foreign-phone Edit + reservation Description update (`updateBookMeBusReservationDescription`) + `ON_HOLD` → `PAID` confirmation (`payBookMeBusReservation`) automation
  - `src/lib/device-session.ts` — `HttpOnly` `ks_device_id` cookie manager for per-staff portal sessions
- **Constants & Types**
  - `src/constants/routes.ts`, `src/types/booking.ts` — Kimseng locations (`from`/`to` IDs) and queue/conflict types
  - `src/constants/bookmebus.ts`, `src/types/bookmebus.ts` — BookMeBus locations, agency IDs (`SUNWAY` `8134`, `SIMA` `7599`, `WEB KS` `8135`, `WOW NOW` `8136`), and queue types
  - `src/types/boarding.ts` — Boarding seat-grid, check-in/header metadata, and diff-alert types
- **Persistence Stores (Neon Postgres / `data/` JSON)**
  - `src/lib/db.ts` — Neon Postgres schema auto-init (`ks_kimseng_bookings`, `ks_bookmebus_bookings`, `ks_app_state`), `1 GB` storage limit & stats, Cambodia (`Asia/Phnom_Penh`) date/month helpers, and auto-prune including `pruneExpiredMonthlyBoardingStates()`
  - `src/lib/store.ts` — Kimseng queue & live transaction clear state
  - `src/lib/bookmebus-store.ts` — BookMeBus queue & live reservation clear state
  - `src/lib/boarding-store.ts` — Boarding sheet check-ins, `descriptionOverrides`, hash-cached seat-grid snapshots, daily/template trip schedules, and departed-seat merge (`ks_app_state` / `data/boarding-sheets.json`)
  - `src/lib/voice-engine-config.ts` — Team-shared Neural TTS engine config & masked status (`ks_app_state` / `data/voice-engine-config.json`)
  - `src/lib/boarding-demo-data.ts` — Demo boarding grid and live change simulators
- **API Routes**
  - `/api/bookings`, `/api/bookings/[id]`, `/api/bookings/[id]/execute`, `/api/auth/kimseng`, `/api/transactions`
  - `/api/bookmebus/bookings`, `/api/bookmebus/bookings/[id]`, `/api/bookmebus/bookings/[id]/execute`, `/api/bookmebus/auth`, `/api/bookmebus/transactions`, `/api/bookmebus/reservations/[id]/print`
  - `/api/bookmebus/boarding` (`GET` live seat grid + notes), `/api/bookmebus/boarding/notes` (`GET`/`PUT` boarding checkmarks & printable driver/plate/trip notes), `/api/bookmebus/boarding/description` (`POST` live BookMeBus reservation description update + `@vercel/functions` custom metrics), `/api/bookmebus/boarding/pay` (`POST` live BookMeBus `ON_HOLD` → `PAID` confirmation + `@vercel/functions` custom metrics)
  - `/api/voice-announce/tts` (`POST` Gemini/Azure/AI Gateway/Standard Neural synthesis + `@vercel/functions` custom metrics), `/api/voice-announce/config` (`GET`/`PUT` team Neural Voice config)
  - `/api/extension/download` (`?format=json` for direct folder save, default `?format=zip` archive), `/api/db/maintenance`
- **UI Components & Chrome Extension**
  - `src/app/page.tsx` & `src/components/portal-shell.tsx` — Entry shell & Suspense data loader
  - `src/app/layout.tsx` & `src/app/globals.css` — Root layout loading `Battambang` font + `/ks-desc-autocomplete.js` (`afterInteractive`) and `.ks-dp-suggest-panel` / `.ks-desc-*` styles
  - `src/app/privacy/page.tsx` — Public Chrome Web Store privacy policy (`v1.2.13` host scope)
  - `src/app/boarding/page.tsx` — Standalone Live Printable Boarding Sheet route (`/boarding`)
  - `public/ks-desc-autocomplete.js` — Built-in bundle of the two-part Khmer Wait Words suggestion engine for KS AI
  - `src/components/unified-dashboard.tsx` — Unified auto-detect input workspace, 2-tier header (`Kimseng` stacked above `BookMeBus` top-right, **Boarding List** & **`1 GB` Neon DB** bottom strip), merged queue, and live tabs
  - `src/components/boarding-workspace.tsx` — Live 15-seat boarding workspace (`🚐 Modern Grid` with compact phone layout including customer name, `📄 BMB Original`, and `📋 Table (1–15)` views, 4-status seat menu `✓ បេន` / `○ ឡើងតាមផ្លូវ` / `<--- ទៅមុន` / `✕ មិនឃើញ` with status-synced seat-number colors, desktop-only bottom-right `💳 Pay` & `🖨 Print` Option A buttons, single-tap seat-number full-info modal, double-click/tap Description → floating editor with Khmer Wait Words panel + departed-ticket fallback, BookMeBus-format **🖨 Print A4**, **🔊 Announce** shortcut, and 3s sequential diff polling)
  - `src/components/voice-announce-workspace.tsx` — Bilingual Khmer + English Lobby PA voice announcer console, Web Audio airport chime, BookMeBus trip quick-fill, and live script editors
  - `src/components/booking-card.tsx` & `src/components/bookmebus-card.tsx` — Queue item cards, inline editors, and Occupied Seat Info panel
  - `src/components/driver-print-modal.tsx` — In-app 80mm Driver Print customization modal (with two-part Khmer Wait Words panel), live `302px` preview, and exported direct `print80mmReceiptHtml` helper
  - `src/components/extension-download-modal.tsx` — Team installer modal (`Save Extension Folder` via `showDirectoryPicker` + ZIP fallback)
  - `src/components/transaction-list.tsx` & `src/components/bookmebus-transaction-list.tsx` — Live portal transaction lists (with **Boarding List →** row launchers)
  - `chrome-extension/` (`manifest.json` v1.2.13, `driver-print.js`, `description-autocomplete.js`, `styles.css`, `README.md`) — BookMeBus 80mm Driver Print + two-part editable Khmer Wait Words Description autocomplete extension (BookMeBus + KS AI)

---

## Portal Investigation Findings (2026-12-05)

### BookMeBus Departure List / 15-Seat Passenger Grid (Verified)
- **Admin UI Location:** **Sell Tickets** (`https://kimsengexpress.bookmebus.com/en/admin/sell_tickets?cur_code=usd`) → open a trip's action menu → **Departure List** (`showDepartureListModal()`, next to **Pick Up List**; print/export route: `/en/admin/reservation_departure_lists?cur_code=usd`).
- **Live JSON API (accessible with KS BOT's saved BookMeBus session):**
  1. `GET /admin/lite_trip_availabilities.json?on_date=DD-MM-YYYY&origin_id=<id>&destination_id=<id>&cur_code=usd&round_trip=false` → returns `trip_id`, `from_stop_id`, and `to_stop_id`.
  2. `GET /admin/seat_layouts.json?trip_id=<id>&from_stop_id=<id>&to_stop_id=<id>&on_date=YYYY-MM-DD&show_all_stops=true&trip_check_in=1` → returns the 2D seat grid under `attributes.layouts[from_stop_id]["VIP VAN"]` (`label`, `status` `0=BLANK`/`1=paid`/`2=on_hold`, `reservation_status`, `reservation_number`, `reservation_token`, `related_seats`, `name`, `gender`, `readable_nationality`, `contact_phone`, `contact_email`, `reservation_issuer`, `reservation_ticket_type`, `reservation_agency_name`, `reference_code`, `reservation_is_request_pickup`, `reservation_pickup_address`, `reservation_pickup_note`, `reservation_description`, `reservation_journey_code`, `reservation_created_at`, `is_next_stop_transfer`, `fare`, `amount`) plus vehicle check-in metadata under `attributes.trip_check_in` (`plate_number`, `state`, and `crews` with `name`, `contact_number`, `crew_type: "driver"`).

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

## Current Session Status (2026-12-22)

- **4-Status Seat Check-In Menu (`<--- ទៅមុន`) & Status-Synced Seat Number Badge Colors (`src/types/boarding.ts`, `src/lib/boarding-store.ts`, `src/components/boarding-workspace.tsx`):**
  - Added `"went_early"` (`<--- ទៅមុន`, amber/orange) directly above `✕ មិនឃើញ` in `SeatStatusMenu`, `SeatDetailModal`, both tally bars, and **`🖨 Print A4`** (`[<---]` + `#fffbeb` tint; print `font-family` and sizing untouched), with widened `min-w-*` triggers and aligned `w-7` menu icon badges so `<---` never overflows.
  - Updated seat number badges (`1`–`15`) across **`🚐 Modern Grid`** (phone & desktop), **`📄 BMB Original`**, **`📋 Table (1–15)`**, `SeatDetailModal`, and **`🖨 Print A4`** to follow the selected check-in status color (`✓ បេន` emerald green, `○ ឡើងតាមផ្លូវ` sky blue, `<--- ទៅមុន` amber/orange, `✕ មិនឃើញ` rose red; unmarked default blue).
- **Customer Name on Compact Phone View (`src/components/boarding-workspace.tsx`):**
  - Added `getDisplayCustomerName` in the `< lg` compact phone view of **`🚐 Modern Grid`** so real English/Khmer customer names (e.g. `Fa`, `Kim`, `za`, `Cody Fuerst`, `ភីពីសី`, `សាវឿន ភារិទ្ធ`) appear in bold right above the phone number while generic `"Passenger"` placeholders stay hidden.
- **Desktop-Only Bottom-Right `💳 Pay` & `🖨 Print` Seat Card Buttons (`src/lib/bookmebus-bot.ts`, `src/app/api/bookmebus/boarding/pay/route.ts`, `src/components/driver-print-modal.tsx`, `src/components/boarding-workspace.tsx`):**
  - Added bottom-right `[💳 Pay]` (when `ON_HOLD`, auto-hidden once `PAID`) and `[🖨 Print]` buttons next to `[ON_HOLD]` / `[PAID]` on desktop (`🚐 Modern Grid` `lg:flex`, `📄 BMB Original`, `📋 Table (1–15)`, and `SeatDetailModal` on `lg:`+; compact `< lg` phone cards untouched).
  - **`💳 Pay`:** Opens `PaySeatConfirmModal` (with multi-seat sibling notice) and calls BookMeBus's live `PUT /en/admin/reservation_payments/<token>?cur_code=usd` (with CSRF retry, session auto-relogin, optimistic `PAID` sync across sibling seats, and Vercel Custom Metrics `boarding.reservation_paid` / `boarding.reservation_pay_duration_ms`).
  - **`🖨 Print` (Option A):** **Single-click** immediately prints the unmodified 80mm BookMeBus receipt via hidden iframe (`print80mmReceiptHtml`); **double-click** opens **`DriverPrintModal`** (upgraded with the full two-part **Khmer Wait Words Suggestion Panel** `window.__ksKhmerSuggest.mountInlinePanel`, replacing the older 4-chip list). Clicking `Print` on an `ON_HOLD` seat detects BookMeBus's `HTTP 302` (`requiresPayment: true`) and prompts 1-click **`💳 Pay & Print 80mm`** / **`💳 Pay & Open Driver Print`**.
- **Neon Postgres (`neondb`) status:** Verified live (`neondb`, `9,093,120` bytes / ~`8.67 MB` of `1,024 MB` / `~0.85%`; tables `ks_app_state`, `ks_bookmebus_bookings`, `ks_kimseng_bookings`; `153` app-state rows including `66` `boarding_%` keys). `"went_early"` stores inside existing `ks_app_state.value` `JSONB` under `boarding_sheet:<sheetKey>`, while `Pay` and `Print` run directly against BookMeBus — **no Neon Postgres (`neondb`) DDL schema or data migration required**.

## Previous Session Status (2026-12-21)

- **Floating Full-Info Description Editor, Single-Tap Seat Number Popup & Built-In Khmer Wait Words Panel (`src/components/boarding-workspace.tsx`, `public/ks-desc-autocomplete.js`, `src/app/globals.css`, `src/app/layout.tsx`):**
  - Replaced the cramped inline card `<textarea>` with a floating **`SeatDetailModal`** (`max-w-2xl`) editor: double-clicking (PC) / double-tapping (phone) any booked seat's **Description** — or single-tapping `+ Note` / `+ Add description` when empty — floats up full passenger info with the Khmer OS Battambang editor placed at the top (auto-focused above mobile keyboards) and the two-part **Khmer Wait Words Suggestion Panel** (`window.__ksKhmerSuggest.mountInlinePanel`, top blue Quick Tags + bottom gray `ចាំ...` phrases trimmed to 3 rows, `Tab` autocomplete, `+ Save Box`, `+ Add Word`, `Edit`, `Reset`) mounted right underneath.
  - Replaced the `~380ms` tap-and-hold gesture (`SeatNumberHoldBadge`) with a **single-tap / single-click `SeatNumberBadge`** across **`🚐 Modern Grid`** (phone & desktop), **`📄 BMB Original`**, and **`📋 Table (1–15)`** to instantly open `SeatDetailModal` in view mode.
  - Left `buildBoardingPrintHtml` CSS and fonts untouched.
- **Departed/Locked Ticket Description Override Fallback (`src/types/boarding.ts`, `src/lib/boarding-store.ts`, `src/lib/bookmebus-bot.ts`, `src/app/api/bookmebus/boarding/notes/route.ts`):**
  - Detects BookMeBus `HTTP 302` (`"Sorry! Cannot edit this reservation!"`) on departed/walk-in tickets (`lockedByBookMeBus: true`) and falls back to saving `descriptionOverrides` (`res:<number>` / `seat:<label>`) on the Boarding Sheet in `ks_app_state` (`boarding_sheet:<sheetKey>`) and printing it in **`🖨 Print A4`**.
- **1-Month Calendar Boarding List Archive, End-of-Month Auto-Erase & `1 GB` Neon Free Limit (`src/lib/db.ts`, `src/lib/boarding-store.ts`, `src/lib/bookmebus-bot.ts`, `src/app/api/bookmebus/boarding/route.ts`, `src/components/unified-dashboard.tsx`):**
  - Extended `NEON_FREE_LIMIT_BYTES` from `500 MB` to **`1 GB` (`1,024 MB`)** in `src/lib/db.ts` and the `Neon DB` meter.
  - Added hash-cached seat-grid snapshots (`boarding_grid:bmb:*`, **0 DB writes** on unchanged 3s polls), saved daily trip schedules (`boarding_day_trips:bmb:*`), 30-min tomorrow full-day route templates (`boarding_route_trips:bmb:*`), `mergeDepartedGridWithSnapshot`, `pruneExpiredMonthlyBoardingStates()` (retaining all days `01`–`31` of the current `Asia/Phnom_Penh` month and erasing finished months `< currentYearMonth`), local expired-month annotation pruning (`pruneExpiredLocalAnnotations`), and `@vercel/functions` metrics `boarding.grid_loaded` / `boarding.grid_load_duration_ms`.
  - **Neon Postgres (`neondb`) status:** Verified live (`neondb`, `8,806,400` bytes / ~`8.40 MB` of `1,024 MB` / `~0.82%`; tables `ks_app_state`, `ks_bookmebus_bookings`, `ks_kimseng_bookings`; `131` app-state rows including `43` `boarding_%` keys). All new Boarding archive and override fields persist inside existing `ks_app_state.value` `JSONB` — **no Neon Postgres (`neondb`) DDL schema migration required**.
- **Chrome Extension `v1.2.13` (`chrome-extension/`, `src/app/privacy/page.tsx`):**
  - Bumped `manifest.json` to **`v1.2.13`**, added `https://kimseng-ai.vercel.app/*`, `http://localhost/*`, and `http://127.0.0.1/*` to `styles.css` and `description-autocomplete.js` matches (keeping `driver-print.js` restricted to `https://kimsengexpress.bookmebus.com/*`), added `data-ks-desc-inline="true"` duplicate-overlay protection + `ks-khmer-suggest-ready` event dispatch, updated `chrome-extension/README.md` & `/privacy`, and built `chrome-store-assets/KS-Driver-Print-Extension-v1.2.13-cws.zip` via `npm run build:cws`.

## Previous Session Status (2026-12-20)

- **Double-Click / Double-Tap Inline Description Editor & Hold-Seat-Number Full-Info Modal (`src/components/boarding-workspace.tsx`, `src/lib/bookmebus-bot.ts`, `src/app/api/bookmebus/boarding/description/route.ts`):**
  - Added **double-click (PC) / double-tap (phone) inline Description editing** (`EditableSeatDescription`) across **`🚐 Modern Grid`** (desktop & compact phone), **`📄 BMB Original`**, **`📋 Table (1–15)`**, and **`SeatDetailModal`**, including subtle `+ Note` / `+ Double-click to add description` triggers for empty descriptions, Khmer OS Battambang `16px` mobile `<textarea>` (preventing iOS auto-zoom), `Enter` save / `Shift+Enter` newline / `Esc` cancel, multi-seat optimistic sync with recomputed fingerprints, and direct BookMeBus persistence via `POST /api/bookmebus/boarding/description` (`updateBookMeBusReservationDescription` preserving all other reservation fields) + Vercel Custom Metrics (`boarding.description_updated`, `boarding.description_update_duration_ms`).
  - Added **tap-and-hold (`~380ms`, scroll-safe) seat number (`1`–`15`)** (`SeatNumberHoldBadge`) opening a large responsive **`SeatDetailModal`** with untruncated passenger & reservation fields, 1-tap `📞 Call` & `Copy` phone buttons, `Open on BookMeBus ↗`, interactive 3-status check-in bar (`✓ បេន` / `○ ឡើងតាមផ្លូវ` / `✕ មិនឃើញ` / `↺ ដកចេញ`), full **`📍 Pickup`** box, and inline **`✎ Edit`** Description.
  - **Neon Postgres (`neondb`) status:** Verified live (`neondb`, `8,585,216` bytes / ~`8.19 MB` of 500 MB; tables `ks_app_state`, `ks_bookmebus_bookings`, `ks_kimseng_bookings`). Description edits save directly to BookMeBus via `save-edit-reservation`, while per-device BookMeBus sessions and boarding annotations continue using existing `ks_app_state` — **no Neon Postgres (`neondb`) schema or data migration required**.
- **Clean Live-Only Boarding Toolbar & Bottom Plate / Driver / Trip Remark Bar (`src/components/boarding-workspace.tsx`, `src/components/unified-dashboard.tsx`, `src/app/boarding/page.tsx`):**
  - Removed Boarding header title/status badges (`Live Passenger Boarding Sheet`, `Live Tablet Boarding Sheet`, `Demo Simulator`, `Live Sync 3s`, `Synced ✓`), Demo Simulator mode & `Test Live Updates` / `Reset Demo Seats` bar, `Switch to Live BookMeBus`, `Original BMB ↗`, and `Fullscreen Tablet ↗` so the Boarding List always operates cleanly in live BookMeBus mode.
  - Moved the 3-input **Vehicle Plate No. / Driver Name & Phone / Trip & Cash Remark** override bar **below** the seat grid/table across **`🚐 Modern Grid`**, **`📋 Table (1–15)`**, and **`📄 BMB Original`**, keeping live tallies above the seats and leaving **`🖨 Print A4`** (top Plate/Driver/Remark header + font stack) unchanged.
  - **Neon Postgres (`neondb`) status:** Verified live (`neondb`, `8,536,064` bytes / ~`8.14 MB` of 500 MB; tables `ks_app_state`, `ks_bookmebus_bookings`, `ks_kimseng_bookings`). Pure UI/layout update using existing `ks_app_state.value` `JSONB` under `boarding_sheet:<sheetKey>` — **no Neon Postgres (`neondb`) schema or data migration required**.
- **Streamlined KS AI 2-Tier Header (`src/components/unified-dashboard.tsx`):**
  - Redesigned the header so **`Kimseng`** is stacked directly above **`BookMeBus`** in the top-right corner level with **`KS AI`**, with **`Boarding List`** (left) and the **`Neon DB` meter + `Prune`** (right) on the bottom strip after a subtle divider.
  - Removed **`Show Browser Window`**, **`Dry Run (Check Seats Only)`**, **`Print Extension`**, and **`🔊 Lobby Voice`** from the main header (bookings always run via fast headless REST API calls; **Lobby Voice** stays accessible from **`🔊 Announce`** inside the Boarding List).
  - **Neon Postgres (`neondb`) status:** UI-only change — **no Neon Postgres (`neondb`) schema or data migration required**.
- **3-Status Seat Check-In Menu (`✓ បេន` | `○ ឡើងតាមផ្លូវ` | `✕ មិនឃើញ`) Across All Views & A4 Print:**
  - Tapping the **top-right tick/status button** (`data-seat-status-trigger`) on any booked seat opens a vertical top-to-bottom Khmer menu (`SeatStatusMenu`) with **`✓ បេន`** (green), **`○ ឡើងតាមផ្លូវ`** (sky-blue), **`✕ មិនឃើញ`** (rose-red), and **`↺ ដកចេញ`** (reset); tapping/scrolling elsewhere on the card/row will not open it (and dismisses it if open). Smart edge positioning prevents horizontal/bottom clipping on mobile (`375px`).
  - Syncs live badges, card/row tints, tally bars, and `🖨 Print A4` (`[✓]` / `[○]` / `[✕]`) across **`🚐 Modern Grid`** (desktop + compact phone), **`📄 BMB Original`**, and **`📋 Table (1–15)`**.
  - Added Vercel Custom Metrics (`boarding.notes_saved`, `boarding.notes_save_duration_ms`) in `PUT /api/bookmebus/boarding/notes`.
  - **Neon Postgres (`neondb`) status:** Verified live (`neondb`, `8,937,472` bytes / ~`8.52 MB` of 500 MB; tables `ks_app_state`, `ks_bookmebus_bookings`, `ks_kimseng_bookings`). `seatStatuses` persists inside the existing `ks_app_state.value` `JSONB` column under `boarding_sheet:<sheetKey>` with automatic backfill from legacy `checkedSeats`, so **no Neon Postgres (`neondb`) schema or data migration (`CREATE TABLE` / `ALTER TABLE`) is required**.

- **`By: Memotechs Integration` → `WOW NOW` (`8136`) Auto-Mapping & Conflict Feedback:**
  - Mapped `By: Memotechs Integration` (and `Memotech` / `WOWNOW` / `WOW NOW` aliases) in `src/constants/bookmebus.ts` (`resolveBookMeBusAgency`) to BookMeBus Agency **`WOW NOW`** (`id: 8136`), automatically generating Description **`WOW NOW <Ticket ID>`** (with foreign phone numbers held via `012786000` and immediately updated to the passenger's international number).
  - Updated `formatConflictBookerFeedback` in `src/lib/kimseng-bot.ts` so Kimseng Occupied Seat conflicts created by `Memotechs Integration` display **`WOW NOW`** + passenger phone number (with Copy button), and updated unified input hints in `src/components/unified-dashboard.tsx`.
  - **Neon Postgres (`neondb`) status:** `agencyId`, `agencyName`, `description`, and `conflictDetails` serialize inside the existing `ks_bookmebus_bookings.payload` and `ks_kimseng_bookings.payload` `JSONB` columns, so **no Neon Postgres (`neondb`) schema or data migration (`CREATE TABLE` / `ALTER TABLE`) is required**.
- **Live Printable Boarding Sheet (`/boarding` — 3 Views: `Modern Grid` Default + New `BMB Original` Mode & BookMeBus A4 Print):**
  - Kept **`🚐 Modern Grid`** & **`📋 Table (1–15)`** as the default Modern view (rounded cards, `Online` / `Agency` / `Direct` badges, cream Description boxes, blue `📍` Pickup box), while fixing the checked-seat transparency bug (`bg-emerald-50` opaque highlight so checked cards remain crisp over dark mode) and merging the front non-seat slots into **`តៃកុងឡាន`** (`lg:col-span-2` Driver Cabin with live driver/plate badge) and linked walking aisles into **`ទ្វារ • ផ្លូវដើរ`** + **`ផ្លូវដើរ`** (`lg:row-span-2` corridor via `computeModernEmptySlotMap`).
  - Added the new **`📄 BMB Original`** view mode and updated **`🖨 Print A4`** to render the white BookMeBus paper Departure List format (centered Route / `Plate Number:` / `Driver:`, always-expanded Quick Overrides & full passenger info, `Bus station:` + `VIP VAN` + Departure Time, joined 1px `#dddddd` grid borders with `#f5f5f5` empty Driver/Aisle cells, cyan `Direct`/`Transfer` (`bmbLegBadge`) & `Pickup` pills, and **bold** values for **`Ticket type`**, **`Description`**, and **`Status: paid`**).
  - Added automatic `driverSummary` (`Name (Phone)`) extraction from `attributes.trip_check_in.crews` in `src/lib/bookmebus-bot.ts` and `src/types/boarding.ts`.
  - **+30% larger text, bold `Ticket type` / `Status`, and Khmer OS Battambang Description font** (see Section 7). UI-only change — **no Neon Postgres (`neondb`) schema or data migration required**.
  - **Neon Postgres (`neondb`) status:** `checkedSeats`, `plateOverride`, `driverNote`, and `cashOrTripNote` persist inside the existing `ks_app_state.value` `JSONB` column under `boarding_sheet:<sheetKey>` (legacy `strokesByCell` keys in existing JSONB rows are safely ignored and stripped on next save) with automatic retention pruning in `src/lib/db.ts` (`WHERE key LIKE 'boarding_sheet:%'`), so **no Neon Postgres (`neondb`) schema or data migration (`CREATE TABLE` / `ALTER TABLE`) is required**.
- **Bilingual Lobby Boarding Voice Announcer (`🔊 Lobby Voice`):**
  - Added the **`🔊 Lobby Voice`** header category pill (`src/components/unified-dashboard.tsx`), **`🔊 Announce`** trip launcher in `BoardingWorkspace`, synchronous click-gesture audio unlock (`unlockAudioOnUserGesture`), `OfflineAudioContext` sample-accurate PA Master WAV renderer (`renderMasteredAnnouncementWav` with `-0.9 dBFS` peak normalization, `165%` / `220%` PA Boost, EQ + compressor + limiter + `Math.tanh` soft-clipping), always-mounted `<audio controls>` **Mastered Audio Player** + `⬇ Download Mastered WAV` + `📋 Copy URL for Edge / Chrome` helper (`src/components/voice-announce-workspace.tsx`), phonetic plate/time script builder (`src/lib/voice-announce.ts`), multi-engine Neural TTS synthesis (`POST /api/voice-announce/tts` supporting **Gemini 2.5 Flash TTS**, **Azure `SreymomNeural`/`PisethNeural`**, **Vercel AI Gateway**, **Edge Browser Natural Neural**, and **PA-Boosted Standard** + `@vercel/functions` custom metrics), and team-shared configuration (`GET`/`PUT /api/voice-announce/config`).
  - **Neon Postgres (`neondb`) status:** Team-shared Neural Voice engine keys/preferences persist in the existing `ks_app_state` table under `voice_announce_engine_config_v1` (while UI preferences, recent plate chips, and `OfflineAudioContext` WAV rendering run client-side), so **no Neon Postgres (`neondb`) schema or data migration (`CREATE TABLE` / `ALTER TABLE`) is required**.
- **Chrome Web Store Publication & `v1.2.12` Packaging:**
  - Extension (`KS Express — 80mm Driver Ticket Print`) is approved and live as **`Published - unlisted`** on the Chrome Web Store (`cobpaekkkfdokaggndeikifccdljphhn`); `npm run build:cws` builds `chrome-store-assets/KS-Driver-Print-Extension-v1.2.12-cws.zip` ready for store update.
  - User custom suggestion words and quick tags are stored client-side in BookMeBus `localStorage`, so updating/installing the CWS extension preserves customizations (teammates switching from **Load unpacked** just remove the old unpacked copy first).
- **redBus Fast BookMeBus Phone Update (Live-Verified `2026-12-10`):**
  - Auto-detects redBus notifications, strips any `R-` prefix and searches bare numeric `<PNR>` on BookMeBus (`query_param=<PNR>`), ignores company `Boarding Point Contact` numbers, preserves all existing reservation fields, and updates `contact_phone` via 3 direct HTTP calls (`~1.5s`).
  - Live-tested and verified end-to-end on `2026-12-10` against PNR `20991442` (`1.49s`, post-update re-read confirmed exact `contact_phone` persistence).
  - **Neon Postgres (`neondb`) status:** All new redBus fields (`taskType`, `passengerName`, `refNo`) are stored inside the existing `ks_bookmebus_bookings.payload` `JSONB` column, so **no Neon Postgres schema or data migration is required**.
- **Deployment & Persistence:** Deployed on **Vercel (`sin1`)** with **Neon Postgres** (`ks_kimseng_bookings`, `ks_bookmebus_bookings`, `ks_app_state` + hourly auto-prune) and per-browser session isolation via `ks_device_id` ([`DEPLOY_VERCEL.md`](./DEPLOY_VERCEL.md)).
- **80mm Driver Ticket Printing & Khmer Description Autocomplete (`chrome-extension/` v1.2.12):**
  - Distributed via the **Print Extension** button in the KS BOT header (`/api/extension/download` folder-save + ZIP fallback); redundant in-app `Print 80mm` buttons were removed from the BookMeBus Live table.
  - **`v1.2.10` — Full Two-Part Word CRUD:** Added user add (`+` / `+ Add Word` with `Top Tag (Blue)` / `Bottom Phrase (Gray)` switcher), inline edit (`Edit` → `✎`), persistent delete (`×`, including built-in defaults and Driver Print presets), cross-panel sync, and two-click `Reset` → `Confirm?` for both the top quick-tag row and bottom phrase suggestions.
  - **`v1.2.11` — Outside-Click Dismissal Fix:** Fixed `#ks-desc-overlay` re-appearing on outside clicks by closing the form silently inside `hideOverlay()`, clearing `activeTextarea` before hiding, and adding capture-phase outside `mousedown` dismissal plus click-to-reopen on Description textareas.
  - **`v1.2.12` — Strict Linked Wait-Location Detection (`extractLinkedWaitLocations`):** Updated both `chrome-extension/driver-print.js` and `src/lib/driver-print.ts` so Driver Print auto-detection extracts **only** contiguous (space-free) tokens directly attached to `ចាំ`, `ចង់ចាំ`, or `ឡើងនៅ`, ignoring surrounding words separated by spaces before or after (and returning empty when no linked marker is present).
  - Added direct **Open on Kimseng ↗** / **Open on BookMeBus ↗** links and clickable departure times across all live transactions and queue cards.
  - Configured **double-click** on BookMeBus's original Print button to open customization (single-click prints unmodified), **`16px` default** font size, bold Driver Phone + Khmer Wait Location placement **directly above `Thank you!`**, **zero top margin above the logo**, and **QR code removal** to save 80mm thermal paper.
  - All extension and autocomplete preferences (`ks_desc_pinned_tags_v1`, `ks_desc_phrases_v1`, `ks_desc_deleted_phrases_v1`, `ks_driver_print_presets_v1`, `ks_driver_print_font_size_v2`) are stored client-side in browser `localStorage`, so **no Neon Postgres (`neondb`) schema or data migration is required**.
- **BookMeBus Departure List / Seat-Grid Investigation:** Completed (`2026-12-05`) — exact UI path and `/admin/seat_layouts.json?...&trip_check_in=1` API schema verified against live data.
- **Kimseng Live Improvements:** Root-caused (`limit=30` seat-row cap and banner/refresh ordering); ready to implement when requested.
- **Khmer `SLY` Support:** Still deferred pending confirmation of target portal(s), auto-seat selection, and agency/description/note rules.
