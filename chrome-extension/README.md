# KS Express — 80mm Driver Ticket Print & Khmer Description Helper (Chrome / Edge Extension)

1. **Two-Part Editable Khmer Wait Words Overlay below `Description`:** Works on both BookMeBus (`https://kimsengexpress.bookmebus.com/*`) and KS AI (`https://kimseng-ai.vercel.app/*`, `http://localhost/*`, `http://127.0.0.1/*`). When focusing or clicking a **Description** box (`sell_tickets` / `reservations`), a floating overlay appears directly below it (and closes automatically when you click outside, press `Esc`, or click `×`). Inside KS AI's floating Boarding List seat-detail modal, the inline two-part panel mounts directly underneath the editor with no duplicate overlay. Type any Khmer keyword (e.g. `ស្ទឹង`, `តេឡា`, `ចោមចៅ`, `ផ្សារ`, `ខល`) and click a chip or press `Tab` to insert the full Khmer waiting phrase. You can add, edit (`Edit` → `✎`), delete (`×`), or reset (`Reset` → `Confirm?`) words in **both** the top blue quick-tag section and bottom gray waiting-phrase section, synced automatically with the Driver Print modal.
2. **80mm Driver Print Modal:** Adds a large, bold **Driver Phone + Khmer Wait Location** box directly above **`Thank you!`** whenever you print a passenger ticket on `https://kimsengexpress.bookmebus.com/`, with zero top margin above the logo and the QR code removed to save paper.

## Install in Chrome or Edge (3 Steps)

1. Open `chrome://extensions` (or `edge://extensions` in Microsoft Edge).
2. Turn ON **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder:
   ```text
   c:\KS BOT\chrome-extension
   ```

## How It Works

1. Open any reservation or sell a ticket on `https://kimsengexpress.bookmebus.com/`:
   - **Single-click** BookMeBus's normal **Print ticket** button → prints the original BookMeBus receipt normally.
   - **Double-click** BookMeBus's normal **Print ticket** button → opens the **80mm Driver Print** customization popup (default **`16px`**) instead of printing immediately.
2. In the **80mm Driver Print** preview popup, you can edit:
   - **Driver Phone(s)** auto-formatted (`088 366 3318`), including extra phones found inside `Description`.
   - **Khmer Wait Location** strictly auto-detected from contiguous (space-free) words linked directly to **`ចាំ`**, **`ចង់ចាំ`**, or **`ឡើងនៅ`** (ignoring surrounding text separated by spaces before or after)—editable if you ever want to paste or adjust manually (with `16px` default font size, switchable to `20px` or `24px`).
   - **Two-Part Editable Khmer Wait Words Suggestion Panel** right below the wait location box — shares the same modern dark panel, 14 editable top blue quick tags (`មកដល់`, `តេរួច`, `យកលុយ`, `Pickup`, `Code:`, `Onederz`, `តេអត់ចូល`, `លេខជាប់រវល់`, `តេចុចបិទ`, `ទៅមុន`, `យឺតម៉ោង`, `កក់ខុសទិសដៅ`, `កក់ខុសម៉ោង`, `យក`), live Khmer/keyword filtering (`Tab` to autocomplete), `+` / `+ Save Box` / `+ Add Word`, `Edit` (`✎` / `×`), and `Reset` (`Confirm?`) persisted in `localStorage`.
   - **Original Description & Pickup** box right below so you can copy any part manually if needed.
   - **Live 80mm Receipt Preview** showing the bold box right above `Thank you!`, zero top margin above the logo, and the QR code removed.
3. Click **Print 80mm Ticket** (or press `Ctrl+Enter`).

> **Note:** After pulling or updating the extension files, open `chrome://extensions` (or `edge://extensions`) and click the **Reload** icon on **KS Express — 80mm Driver Ticket Print** so the updated script takes effect.
