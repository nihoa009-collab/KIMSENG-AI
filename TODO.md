# Uncompleted Tasks & Continuation Guide

This file records the pending feature work discussed at handoff so development can resume immediately on another device.

---

## Pending Task: Khmer `SLY` Booking Message Auto-Detection & Execution

Add support in the unified input box (`src/lib/input-detector.ts`, parsers, and bot executors) for Khmer booking messages containing `SLY` / `TRX-SLY` references.

### Exact Samples Provided

**Sample 1 — Passenger count only (no explicit seat number):**
```text
សួស្តីបងថ្ងៃទី 05-Dec-2026 សុំភ្ញៀវទៅ ភ្នំពេញ-កំពត ពេលព្រឹក ម៉ោង 6:00 AM 01 នាក់  អរគុណបង 
TRX-SLY480739
```

**Sample 2 — Explicit seat number (`កៅអីលេខ 8`) + Note (`* សំគាល់ៈ ...`):**
```text
សួស្តីបងថ្ងៃទី 04-Dec-2026 សុំភ្ញៀវពី កំពត-ភ្នំពេញ ពេលព្រឹក ម៉ោង 11:30 AM 01 នាក់ កៅអីលេខ 8 អរគុណបង SLY485400

* សំគាល់ៈ  គាត់តទៅបាត់ដំបង
```

### Fields Present in This Format
- **Date (`ថ្ងៃទី ...`):** `DD-Mon-YYYY` (e.g., `05-Dec-2026`, `04-Dec-2026`)
- **Route (`ភ្នំពេញ-កំពត` / `កំពត-ភ្នំពេញ`):** Khmer location aliases already exist in `src/constants/routes.ts` and `src/constants/bookmebus.ts`, plus verify route prefixes like `ទៅ` / `ពី` are stripped cleanly before `resolveLocationId`
- **Departure Time (`ម៉ោង ...`):** `6:00 AM`, `11:30 AM` (support optional Khmer period hints like `ពេលព្រឹក` / `ពេលល្ងាច` / `ពេលរសៀល` if AM/PM is omitted)
- **Passenger Count (`01 នាក់`):** e.g., `01 នាក់` (`1` seat needed)
- **Optional Explicit Seat (`កៅអីលេខ ...`):** e.g., `កៅអីលេខ 8` -> `["8"]` (multi-seat comma/space separation supported)
- **Reference Code:** `TRX-SLY480739` / `SLY485400` (`/(?:TRX-)?SLY\d+/i`)
- **Optional Note:** lines starting with `* សំគាល់` (e.g. `* សំគាល់ៈ  គាត់តទៅបាត់ដំបង`)

### Questions to Confirm Before Coding
Ask/confirm these 4 business rules first:
1. **Target Portal(s):** Should Khmer `SLY` messages book on **Kimseng Express** (`admin.kimsengexpress.com`), **BookMeBus** (`kimsengexpress.bookmebus.com`), or **both**?
2. **Seat Auto-Selection Rule (when only `01 នាក់` / count is given, without `កៅអីលេខ`):**
   - Should the bot automatically pick the first available seat(s) (e.g., lowest available seat number from `preview-seat-layout` / BookMeBus seat map) and report back the assigned seat number(s)?
3. **BookMeBus Fields (if BookMeBus is used):**
   - Which **Agency** should be selected for `SLY` (`SUNWAY`, `SIMA`, `SOVANNAPHUM`, etc.)? (Note: check current `BOOKMEBUS_AGENCIES` in `src/constants/bookmebus.ts` — there is no `"SLY"` agency in the 26 cached options yet.)
   - What should go into **Description** (e.g. `SLY485400` / `TRX-SLY480739` + optional note)?
   - What **Mobile number** should be used (default `012786000`)?
4. **Kimseng Express Fields (if Kimseng Express is used):**
   - Keep Kimseng defaults (Walk-in / Cash / default phone), or populate `SLY485400` / `* សំគាល់ៈ ...` into the `notation` / Note field?

### Files Expected to Change Once Rules Are Confirmed
- `src/lib/input-detector.ts` — detect Khmer `SLY` / `ថ្ងៃទី` / `កៅអីលេខ` / `នាក់` blocks and route to the chosen portal(s)
- `src/lib/parser.ts` and/or `src/lib/bookmebus-parser.ts` — extract route, date (`DD-Mon-YYYY`), time, seat count vs explicit seat(s), `SLY` reference, and note
- `src/types/booking.ts` / `src/types/bookmebus.ts` — optional `seatCount` (auto-pick count when explicit seats aren't specified) and `note` fields
- `src/lib/kimseng-bot.ts` and/or `src/lib/bookmebus-bot.ts` — select first N available seats when `seats.length === 0 && seatCount > 0`, and fill Note/Description per confirmed rules

---

## How to Continue on Another Device

1. Install dependencies & Playwright Chromium:
   ```bash
   npm install
   npx playwright install chromium
   npm run dev
   ```
2. Open [http://localhost:3000](http://localhost:3000) and sign in to **Kimseng** and **BookMeBus** in the header (since `.playwright-auth/` and `data/` are gitignored).
3. Start your next AI session with:
   > "Read `README.md` and `TODO.md`. Let's complete the Khmer `SLY` booking task in `TODO.md`. Here are my answers to the 4 questions: ..."
