import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const EXT_DIR = path.join(ROOT_DIR, "chrome-extension");
const OUT_DIR = path.join(ROOT_DIR, "chrome-store-assets");

const CWS_RUNTIME_FILES = [
  "manifest.json",
  "driver-print.js",
  "description-autocomplete.js",
  "styles.css",
  "icon16.png",
  "icon48.png",
  "icon128.png",
];

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, "/");
    const nameBuf = Buffer.from(cleanName, "utf8");
    const dataBuf = entry.data;
    const sum = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(sum, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(sum, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}

function buildIconHtml(size) {
  const padding = size === 128 ? 16 : size === 48 ? 4 : 1;
  const inner = size - padding * 2;
  const radius = Math.max(3, Math.round(inner * 0.22));
  const strokeWidth = size >= 48 ? Math.max(2, Math.round(inner * 0.032)) : 1;

  if (size <= 16) {
    return `<!doctype html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;width:${size}px;height:${size}px;background:transparent;display:flex;align-items:center;justify-content:center;">
  <svg width="${inner}" height="${inner}" viewBox="0 0 14 14" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#0284c7"/>
      </linearGradient>
    </defs>
    <rect x="0.5" y="0.5" width="13" height="13" rx="3" fill="url(#bg)" stroke="#38bdf8" stroke-width="1"/>
    <text x="7" y="9.8" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="7" font-weight="900" fill="#ffffff">KS</text>
  </svg>
</body>
</html>`;
  }

  return `<!doctype html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;width:${size}px;height:${size}px;background:transparent;display:flex;align-items:center;justify-content:center;">
  <svg width="${inner}" height="${inner}" viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="55%" stop-color="#0c4a6e"/>
        <stop offset="100%" stop-color="#0284c7"/>
      </linearGradient>
    </defs>
    <rect x="2" y="2" width="92" height="92" rx="${Math.round((radius / inner) * 96)}" fill="url(#bg)" stroke="#38bdf8" stroke-width="${Math.max(2, Math.round((strokeWidth / inner) * 96))}"/>
    <!-- Receipt / 80mm ticket card -->
    <rect x="20" y="14" width="56" height="68" rx="7" fill="#ffffff" />
    <rect x="27" y="22" width="42" height="10" rx="3" fill="#0f172a"/>
    <text x="48" y="30" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="8.5" font-weight="800" fill="#38bdf8" letter-spacing="0.6">KS 80MM</text>
    <line x1="27" y1="39" x2="69" y2="39" stroke="#cbd5e1" stroke-width="2" stroke-dasharray="3 2"/>
    <line x1="27" y1="46" x2="62" y2="46" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/>
    <line x1="27" y1="53" x2="54" y2="53" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/>
    <!-- Highlighted Driver Box -->
    <rect x="26" y="60" width="44" height="15" rx="3.5" fill="#e0f2fe" stroke="#0284c7" stroke-width="2.2"/>
    <line x1="33" y1="67.5" x2="63" y2="67.5" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/>
  </svg>
</body>
</html>`;
}

function buildScreenshotHtml(extCss) {
  const pinnedTags = [
    "មកដល់",
    "តេរួច",
    "យកលុយ",
    "Pickup",
    "Code:",
    "Onederz",
    "តេអត់ចូល",
    "លេខជាប់រវល់",
    "តេចុចបិទ",
    "ទៅមុន",
    "យឺតម៉ោង",
    "កក់ខុសទិសដៅ",
    "កក់ខុសម៉ោង",
    "យក",
  ];
  const sampleChips = [
    "ចាំរង្វង់មូលនាងមច្ឆា",
    "ចាំរង្វង់មូលបាយ៉ង់",
    "ចាំផ្សារព្រែកលាប",
    "ចាំបាក់ខែង",
    "ចាំស្ពានព្រែកតាមាក់",
  ];

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 1280px;
    height: 800px;
    overflow: hidden;
    background: #111827;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Khmer OS Battambang", "Noto Sans Khmer", Arial, sans-serif;
  }
  /* Mock BookMeBus backdrop */
  .bmb-backdrop {
    position: fixed;
    inset: 0;
    background: linear-gradient(135deg, #1e293b 0%, #0f172a 100%);
    opacity: 0.95;
  }
  .bmb-topbar {
    height: 52px;
    background: #0f172a;
    border-bottom: 1px solid #334155;
    display: flex;
    align-items: center;
    padding: 0 28px;
    color: #94a3b8;
    font-size: 14px;
    font-weight: 600;
    gap: 14px;
  }
  ${extCss}
  #ks-dp-overlay {
    background: rgba(15, 23, 42, 0.58) !important;
  }
  #ks-dp-modal {
    max-width: 1080px !important;
  }
</style>
</head>
<body>
  <div class="bmb-backdrop">
    <div class="bmb-topbar">
      <span>Kim Seng Express — BookMeBus Admin</span>
      <span>•</span>
      <span>80mm Driver Ticket Print + Khmer Wait Words</span>
    </div>
  </div>

  <div id="ks-dp-overlay">
    <div id="ks-dp-modal">
      <div class="ks-dp-header">
        <h3 class="ks-dp-title">80mm Driver Print — Big Phone &amp; Khmer Wait Location</h3>
        <button type="button" class="ks-dp-close">✕ Close</button>
      </div>
      <div class="ks-dp-body">
        <div>
          <div class="ks-dp-field">
            <label class="ks-dp-label">Driver Phone Number(s) — Big Bold</label>
            <input type="text" class="ks-dp-input" value="096 517 5866" />
          </div>
          <div class="ks-dp-field">
            <div class="ks-dp-label-row">
              <span class="ks-dp-label" style="margin-bottom:0;">Khmer Wait Location / Driver Note (Above Thank you!)</span>
              <div style="display:flex;gap:4px;">
                <button type="button" class="ks-dp-btn-sm active">16px</button>
                <button type="button" class="ks-dp-btn-sm">20px</button>
                <button type="button" class="ks-dp-btn-sm">24px</button>
              </div>
            </div>
            <textarea rows="2" class="ks-dp-textarea">ចាំរង្វង់មូលនាងមច្ឆា&#10;តេរួច យកលុយ</textarea>
            <div class="ks-dp-btn-row">
              <button type="button" class="ks-dp-btn-sm">Auto-Detect</button>
              <button type="button" class="ks-dp-btn-sm">Use Full Description</button>
              <button type="button" class="ks-dp-btn-sm">Clear</button>
            </div>
          </div>
          <div class="ks-dp-field">
            <div class="ks-dp-suggest-panel">
              <div class="ks-desc-pinned-row">
                ${pinnedTags.map((t) => `<button type="button" class="ks-desc-pinned-chip">${t}</button>`).join("")}
              </div>
              <div class="ks-desc-row2">
                <div class="ks-desc-chips">
                  ${sampleChips
                    .map(
                      (c, idx) =>
                        `<div class="ks-desc-chip${idx === 0 ? " ks-desc-chip-active" : ""}"><button type="button" class="ks-desc-chip-btn">${c}</button></div>`
                    )
                    .join("")}
                </div>
                <div class="ks-desc-header-actions">
                  <button type="button" class="ks-desc-btn">+ Save Box</button>
                  <button type="button" class="ks-desc-btn">+ Add Word</button>
                </div>
              </div>
            </div>
          </div>
          <div class="ks-dp-ref-box">
            <div class="ks-dp-ref-title">Original Description &amp; Pickup (Selectable for manual copy)</div>
            <p class="ks-dp-ref-text">ចាំរង្វង់មូលនាងមច្ឆា 0965175866 (តេរួច យកលុយ)</p>
          </div>
          <div class="ks-dp-actions">
            <button type="button" class="ks-dp-primary">Print 80mm Ticket</button>
            <button type="button" class="ks-dp-secondary">Print Original (No Box)</button>
          </div>
        </div>

        <div class="ks-dp-preview-wrap">
          <div class="ks-dp-ref-title">Live 80mm Preview (Above Thank you!)</div>
          <div class="ks-dp-preview-card" style="font-size:12px;line-height:1.4;">
            <div style="text-align:center;font-weight:800;font-size:14px;margin-bottom:2px;">Kim Seng Express</div>
            <div style="text-align:center;font-size:10px;color:#334155;">Tel: 016 786 000 | 017 786 000 | 012 786 000</div>
            <div style="text-align:center;font-weight:700;margin:6px 0 4px;">Receipt</div>
            <div style="display:flex;justify-content:space-between;"><span>Reservation No.:</span><strong>20981246</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>Direction:</span><strong>PHNOM PENH - SIEM REAP</strong></div>
            <div style="display:flex;justify-content:space-between;"><span>Departure:</span><span>Wed, Dec 9, 2026 02:30 PM</span></div>
            <div style="display:flex;justify-content:space-between;"><span>Contacting number:</span><span>+855965175866</span></div>
            <hr style="border:0;border-top:1px dashed #64748b;margin:6px 0;" />
            <div style="display:flex;justify-content:space-between;font-weight:700;"><span>No. 1 — VIP VAN</span><span>Seat 6</span></div>
            <div style="display:flex;justify-content:space-between;margin-top:4px;"><span>Amount to pay:</span><strong>$ 13.00</strong></div>
            <hr style="border:0;border-top:1px dashed #64748b;margin:8px 0;" />
            <div class="ks-driver-box" style="margin:6px 0;">
              <div class="ks-driver-phone" style="font-size:16px;">096 517 5866</div>
              <hr style="border:0;border-top:1px dashed #000;margin:4px 0;" />
              <div class="ks-driver-location" style="font-size:16px;">ចាំរង្វង់មូលនាងមច្ឆា&#10;តេរួច យកលុយ</div>
            </div>
            <div style="text-align:center;margin-top:6px;font-size:11px;">Thank you!</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildPromoTileHtml() {
  return `<!doctype html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;width:440px;height:280px;overflow:hidden;background:linear-gradient(135deg,#0f172a 0%,#0c4a6e 55%,#0284c7 100%);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Khmer OS Battambang','Noto Sans Khmer',Arial,sans-serif;color:#f8fafc;display:flex;flex-direction:column;justify-content:space-between;padding:24px;box-sizing:border-box;">
  <div style="display:flex;align-items:center;justify-content:space-between;">
    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:rgba(56,189,248,0.18);border:1px solid #38bdf8;color:#7dd3fc;font-size:11px;font-weight:700;letter-spacing:0.04em;">KIM SENG EXPRESS</span>
    <span style="font-size:12px;color:#cbd5e1;font-weight:700;">80MM THERMAL</span>
  </div>
  <div>
    <div style="font-size:26px;font-weight:800;line-height:1.2;margin-bottom:8px;color:#ffffff;">80mm Driver Ticket Print</div>
    <div style="font-size:14px;color:#e0f2fe;line-height:1.45;">Bold phone &amp; Khmer wait location above &ldquo;Thank you!&rdquo; + live Khmer Wait Words autocomplete.</div>
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;">
    <span style="background:#0f172a;border:1px solid #38bdf8;border-radius:8px;padding:4px 10px;font-size:12px;font-weight:700;">មកដល់</span>
    <span style="background:#0f172a;border:1px solid #38bdf8;border-radius:8px;padding:4px 10px;font-size:12px;font-weight:700;">តេរួច</span>
    <span style="background:#0f172a;border:1px solid #38bdf8;border-radius:8px;padding:4px 10px;font-size:12px;font-weight:700;">យកលុយ</span>
    <span style="background:#0f172a;border:1px solid #38bdf8;border-radius:8px;padding:4px 10px;font-size:12px;font-weight:700;">16px Box</span>
  </div>
</body>
</html>`;
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  const manifestRaw = await fs.readFile(path.join(EXT_DIR, "manifest.json"), "utf8");
  const manifest = JSON.parse(manifestRaw);

  if (typeof manifest.description !== "string" || manifest.description.length > 132) {
    throw new Error(
      `manifest.json description exceeds 132 characters (${manifest.description?.length || 0})`
    );
  }
  if (!manifest.icons || !manifest.icons["16"] || !manifest.icons["48"] || !manifest.icons["128"]) {
    throw new Error("manifest.json must declare icons for 16, 48, and 128.");
  }

  const extCss = await fs.readFile(path.join(EXT_DIR, "styles.css"), "utf8");

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ deviceScaleFactor: 1 });
    const page = await context.newPage();

    // 1. Render transparent extension icons (16, 48, 128)
    for (const size of [16, 48, 128]) {
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(buildIconHtml(size), { waitUntil: "load" });
      await page.screenshot({
        path: path.join(EXT_DIR, `icon${size}.png`),
        type: "png",
        omitBackground: true,
      });
    }
    await fs.copyFile(path.join(EXT_DIR, "icon128.png"), path.join(OUT_DIR, "icon-128x128.png"));

    // 2. Render 1280x800 RGB JPEG screenshot (no alpha channel)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.setContent(buildScreenshotHtml(extCss), { waitUntil: "load" });
    await page.screenshot({
      path: path.join(OUT_DIR, "screenshot-1280x800.jpg"),
      type: "jpeg",
      quality: 95,
    });

    // 3. Render 440x280 RGB JPEG small promo tile (no alpha channel)
    await page.setViewportSize({ width: 440, height: 280 });
    await page.setContent(buildPromoTileHtml(), { waitUntil: "load" });
    await page.screenshot({
      path: path.join(OUT_DIR, "promo-tile-440x280.jpg"),
      type: "jpeg",
      quality: 95,
    });
  } finally {
    await browser.close();
  }

  // 4. Build root-level Chrome Web Store ZIP (manifest.json at root)
  const zipEntries = [];
  for (const fileName of CWS_RUNTIME_FILES) {
    const filePath = path.join(EXT_DIR, fileName);
    const data = await fs.readFile(filePath);
    if (data.length === 0) {
      throw new Error(`Extension file is empty: ${fileName}`);
    }
    zipEntries.push({ name: fileName, data });
  }

  const zipBuffer = buildZipBuffer(zipEntries);
  if (zipBuffer[0] !== 0x50 || zipBuffer[1] !== 0x4b || zipBuffer[2] !== 0x03 || zipBuffer[3] !== 0x04) {
    throw new Error("Generated ZIP signature check failed.");
  }

  const safeVersion = String(manifest.version || "1.0.0").replace(/[^A-Za-z0-9._-]/g, "");
  const zipName = `KS-Driver-Print-Extension-v${safeVersion}-cws.zip`;
  const zipPath = path.join(OUT_DIR, zipName);
  await fs.writeFile(zipPath, zipBuffer);

  console.log(`Built Chrome Web Store package v${safeVersion}:`);
  console.log(`- ZIP (manifest.json at root, ${zipEntries.length} files): ${zipPath}`);
  console.log(`- Store Icon (128x128 PNG): ${path.join(OUT_DIR, "icon-128x128.png")}`);
  console.log(`- Screenshot (1280x800 JPEG): ${path.join(OUT_DIR, "screenshot-1280x800.jpg")}`);
  console.log(`- Promo Tile (440x280 JPEG): ${path.join(OUT_DIR, "promo-tile-440x280.jpg")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
