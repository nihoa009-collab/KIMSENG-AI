# KS Express — 80mm Driver Ticket Print (Chrome / Edge Extension)

Adds a large, bold **Driver Phone + Khmer Wait Location** box directly above **`Thank you!`** whenever you print a passenger ticket on `https://kimsengexpress.bookmebus.com/`.

## Install in Chrome or Edge (3 Steps)

1. Open `chrome://extensions` (or `edge://extensions` in Microsoft Edge).
2. Turn ON **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder:
   ```text
   c:\KS BOT\chrome-extension
   ```

## How It Works

1. Open any reservation or sell a ticket on `https://kimsengexpress.bookmebus.com/` and click BookMeBus's normal **Print ticket** button.
2. Instead of printing tiny text immediately, the **80mm Driver Print** preview pops up with:
   - **Driver Phone(s)** auto-formatted (`088 366 3318`), including extra phones found inside `Description`.
   - **Khmer Wait Location** auto-detected with payment/office noise stripped—editable if you ever want to paste or adjust manually.
   - **Quick Wait Location Chips** (click to insert, `+ Save Quick Chip` to save frequent spots).
   - **Original Description & Pickup** box right below so you can copy any part manually if needed.
   - **Live 80mm Receipt Preview** showing the bold box right above `Thank you!`.
3. Click **Print 80mm Ticket** (or press `Ctrl+Enter`).
