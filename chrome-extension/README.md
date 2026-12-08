# KS Express — 80mm Driver Ticket Print (Chrome / Edge Extension)

Adds a large, bold **Driver Phone + Khmer Wait Location** box directly above **`Thank you!`** whenever you print a passenger ticket on `https://kimsengexpress.bookmebus.com/`, with zero top margin above the logo and the QR code removed to save paper—plus **auto-opens the exact departure time's seat view** when clicking **Open on Kimseng ↗**, **Open on BookMeBus ↗**, or any departure time inside KS BOT.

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
   - **Khmer Wait Location** auto-detected with payment/office noise stripped—editable if you ever want to paste or adjust manually (with `16px` default font size, switchable to `20px` or `24px`).
   - **Quick Wait Location Chips** (click to insert, `+ Save Quick Chip` to save frequent spots).
   - **Original Description & Pickup** box right below so you can copy any part manually if needed.
   - **Live 80mm Receipt Preview** showing the bold box right above `Thank you!`, zero top margin above the logo, and the QR code removed.
3. Click **Print 80mm Ticket** (or press `Ctrl+Enter`).

## Direct Departure Seat Auto-Open (from KS BOT)

When you click **Open on BookMeBus ↗**, **Open on Kimseng ↗**, or any departure time inside KS BOT (`#ks_time=...`), the extension automatically finds that exact departure time on BookMeBus (`View trip`) or Kimseng Express (`Select Seat`) and opens its seat map directly.

> **Note:** After pulling or updating the extension files, open `chrome://extensions` (or `edge://extensions`) and click the **Reload** icon on **KS Express — 80mm Driver Ticket Print** so the updated script takes effect.
