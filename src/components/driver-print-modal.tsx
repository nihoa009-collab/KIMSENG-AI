"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  injectDriverBoxIntoReceiptHtml,
  type BookMeBusPrintData,
} from "@/lib/driver-print";
import { cn } from "@/lib/utils";

interface DriverPrintModalProps {
  targetId: string | null;
  reservationLabel?: string;
  onClose: () => void;
}

const PRESETS_STORAGE_KEY = "ks_driver_print_presets_v1";
const FONT_SIZE_STORAGE_KEY = "ks_driver_print_font_size_v2";

const DEFAULT_PRESETS = [
  "ចាំច្រមុះជ្រូកស្ទឹងមានជ័យ",
  "ចាំតេឡាហួសស្ពានដែក",
  "ចាំមុខផ្សារ",
  "ខលទៅគាត់មុនផង",
];

function readStoredPresets(): string[] {
  if (typeof window === "undefined") return DEFAULT_PRESETS;
  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return DEFAULT_PRESETS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cleaned = parsed.map((v) => String(v).trim()).filter(Boolean);
      return cleaned.length > 0 ? cleaned : DEFAULT_PRESETS;
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PRESETS;
}

function readStoredFontSize(): 16 | 20 | 24 {
  if (typeof window === "undefined") return 16;
  try {
    const raw = Number(window.localStorage.getItem(FONT_SIZE_STORAGE_KEY));
    if (raw === 16 || raw === 20 || raw === 24) return raw;
  } catch {
    // ignore
  }
  return 16;
}

const RECEIPT_PRINT_CSS = `
  @page { size: 80mm auto; margin: 0mm 1.5mm 2mm 1.5mm; }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: #fff;
    color: #000;
    font-family: 'Khmer', 'Noto Sans Khmer', 'Khmer OS Battambang', Arial, sans-serif;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    width: 76mm;
    margin: 0 auto;
    padding: 0 1mm 2mm;
  }
  main.content { width: 100% !important; position: relative; margin-top: 0 !important; padding-top: 0 !important; }
  main.content > table { margin-top: 0 !important; padding-top: 0 !important; }
  main.content > table > tbody > tr:first-child > td,
  main.content > table > tr:first-child > td { padding-top: 0 !important; margin-top: 0 !important; }
  table { width: 100%; border-collapse: collapse; }
  td, th { vertical-align: top; color: #000; }
  h4 { margin: 4px 0; }
  .receipt-label-lg-kh { font-size: 13px; }
  .receipt-label-md-kh { font-size: 11px; }
  .receipt-label-sm-kh { font-size: 9px; }
  .receipt-label-lg-en { font-size: 13px; }
  .receipt-label-md-en { font-size: 11px; }
  .receipt-label-sm-en { font-size: 10px; }
  .logo-gray { filter: grayscale(100%); max-width: 100%; margin-top: 0 !important; margin-bottom: 2px !important; }
  img[src*="qr_code" i],
  img[src*="reservation_qr_codes" i],
  img[alt*="qr" i],
  main.content canvas,
  main.content svg {
    display: none !important;
  }
  .ks-driver-cell { padding: 6px 0 !important; }
  .ks-driver-box {
    border: 2px solid #000 !important;
    border-radius: 4px;
    padding: 7px 6px !important;
    text-align: center;
    background: #fff !important;
  }
  .ks-driver-phone {
    font-weight: 800 !important;
    color: #000 !important;
    line-height: 1.25 !important;
  }
  .ks-driver-location {
    font-family: 'Khmer OS Battambang', 'Noto Sans Khmer', 'Khmer', Arial, sans-serif !important;
    font-weight: 700 !important;
    color: #000 !important;
    line-height: 1.45 !important;
  }
  @media print {
    body { width: 100%; padding: 0; }
    [style*="page-break-after"] { page-break-after: auto !important; }
  }
`;

export function DriverPrintModal({
  targetId,
  reservationLabel,
  onClose,
}: DriverPrintModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printData, setPrintData] = useState<BookMeBusPrintData | null>(null);

  const [phoneText, setPhoneText] = useState("");
  const [locationText, setLocationText] = useState("");
  const [fontSizePx, setFontSizePx] = useState<16 | 20 | 24>(readStoredFontSize);
  const [presets, setPresets] = useState<string[]>(readStoredPresets);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError(null);
      setPrintData(null);

      try {
        const res = await fetch(
          `/api/bookmebus/reservations/${encodeURIComponent(targetId)}/print`
        );
        const json = (await res.json()) as {
          ok?: boolean;
          data?: BookMeBusPrintData;
          message?: string;
        };

        if (cancelled) return;
        if (!res.ok || !json.ok || !json.data) {
          setError(json.message || "Failed to load BookMeBus print receipt.");
          return;
        }

        setPrintData(json.data);
        setPhoneText(json.data.extraction.phoneDisplay);
        setLocationText(json.data.extraction.detectedLocation);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Network error loading receipt."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [targetId]);

  const previewMainHtml = useMemo(() => {
    if (!printData) return "";
    return injectDriverBoxIntoReceiptHtml(printData.receiptMainHtml, {
      phoneText,
      locationText,
      fontSizePx,
    });
  }, [printData, phoneText, locationText, fontSizePx]);

  const triggerPrint = useCallback(
    (includeDriverBox: boolean) => {
      if (!printData) return;

      const bodyHtml = includeDriverBox
        ? injectDriverBoxIntoReceiptHtml(printData.receiptMainHtml, {
            phoneText,
            locationText,
            fontSizePx,
          })
        : printData.receiptMainHtml;

      const docHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${printData.reservationNo} — 80mm Driver Receipt</title>
  <link href="https://fonts.googleapis.com/css?family=Khmer" rel="stylesheet" />
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Khmer:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>${RECEIPT_PRINT_CSS}</style>
</head>
<body>${bodyHtml}</body>
</html>`;

      if (iframeRef.current) {
        iframeRef.current.remove();
        iframeRef.current = null;
      }

      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      document.body.appendChild(iframe);
      iframeRef.current = iframe;

      let printed = false;
      const runPrint = () => {
        if (printed) return;
        printed = true;
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          // ignore
        }
      };

      iframe.onload = () => {
        const win = iframe.contentWindow;
        const fontsReady = win?.document?.fonts?.ready;
        if (fontsReady) {
          Promise.race([
            fontsReady,
            new Promise((resolve) => window.setTimeout(resolve, 700)),
          ]).then(() => window.setTimeout(runPrint, 80));
        } else {
          window.setTimeout(runPrint, 250);
        }
      };

      iframe.srcdoc = docHtml;
    },
    [printData, phoneText, locationText, fontSizePx]
  );

  useEffect(() => {
    if (!targetId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && printData) {
        e.preventDefault();
        triggerPrint(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [targetId, onClose, printData, triggerPrint]);

  useEffect(() => {
    return () => {
      if (iframeRef.current) {
        iframeRef.current.remove();
        iframeRef.current = null;
      }
    };
  }, []);

  if (!targetId) return null;

  const savePresets = (next: string[]) => {
    setPresets(next);
    try {
      window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleFontSizeChange = (size: 16 | 20 | 24) => {
    setFontSizePx(size);
    try {
      window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(size));
    } catch {
      // ignore
    }
  };

  const handleSaveCurrentPreset = () => {
    const val = locationText.trim();
    if (!val || presets.includes(val)) return;
    savePresets([val, ...presets].slice(0, 20));
  };

  const handleRemovePreset = (preset: string) => {
    savePresets(presets.filter((p) => p !== preset));
  };

  const handleChipClick = (preset: string) => {
    const cur = locationText.trim();
    if (!cur) {
      setLocationText(preset);
    } else if (!cur.includes(preset)) {
      setLocationText(`${cur}\n${preset}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              80mm Driver Ticket Print{" "}
              <span className="font-mono text-amber-600 dark:text-amber-400">
                {printData?.reservationNo || reservationLabel || targetId}
              </span>
            </h2>
            {printData && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {[
                  printData.direction,
                  printData.departure,
                  printData.seats.length > 0 ? `Seat(s): ${printData.seats.join(", ")}` : "",
                  printData.status,
                ]
                  .filter(Boolean)
                  .join(" • ")}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            ✕ Close
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading && (
            <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
              Loading BookMeBus receipt and reservation details...
            </div>
          )}

          {error && !loading && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {printData && !loading && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: Editor & Quick Tools */}
              <div className="space-y-4 lg:col-span-7">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Driver Phone Number(s) — Big Bold
                  </label>
                  <input
                    type="text"
                    value={phoneText}
                    onChange={(e) => setPhoneText(e.target.value)}
                    placeholder="e.g. 088 366 3318 / 081 555 768"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Khmer Wait Location / Driver Note (Above &ldquo;Thank you!&rdquo;)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">Size:</span>
                      {([16, 20, 24] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => handleFontSizeChange(sz)}
                          className={cn(
                            "rounded-md border px-2 py-0.5 text-[11px] font-semibold transition",
                            fontSizePx === sz
                              ? "border-blue-600 bg-blue-600 text-white"
                              : "border-slate-300 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          )}
                        >
                          {sz}px
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={locationText}
                    onChange={(e) => setLocationText(e.target.value)}
                    placeholder="Auto-detected Khmer wait location appears here, or paste/edit manually..."
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base font-semibold text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLocationText(printData.extraction.detectedLocation)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Auto-Detect
                    </button>
                    <button
                      type="button"
                      disabled={!printData.extraction.rawDescription}
                      onClick={() => setLocationText(printData.extraction.rawDescription)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Use Full Description
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocationText("")}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      disabled={!locationText.trim() || presets.includes(locationText.trim())}
                      onClick={handleSaveCurrentPreset}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      + Save Quick Chip
                    </button>
                  </div>
                </div>

                {/* Quick Chips */}
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Quick Wait Locations (Click to add)
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {presets.map((preset) => (
                      <span
                        key={preset}
                        className="inline-flex items-center overflow-hidden rounded-full border border-slate-200 bg-slate-100 text-xs dark:border-slate-700 dark:bg-slate-800"
                      >
                        <button
                          type="button"
                          onClick={() => handleChipClick(preset)}
                          className="px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700"
                        >
                          {preset}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemovePreset(preset)}
                          title="Remove chip"
                          className="border-l border-slate-200 px-1.5 py-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:hover:bg-rose-950/50"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Original Description Reference */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Original Description &amp; Pickup (Selectable for manual copy)
                  </div>
                  <p className="mt-1 select-text whitespace-pre-wrap break-words text-xs text-slate-800 dark:text-slate-200">
                    {printData.extraction.rawDescription || "— (No description)"}
                  </p>
                  {(printData.extraction.pickupAddress || printData.extraction.pickupNote) && (
                    <p className="mt-1.5 select-text border-t border-slate-200 pt-1.5 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                      Pickup:{" "}
                      {[printData.extraction.pickupAddress, printData.extraction.pickupNote]
                        .filter(Boolean)
                        .join(" — ")}
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => triggerPrint(true)}
                    className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-700"
                  >
                    Print 80mm Ticket
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerPrint(false)}
                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Print Original (No Box)
                  </button>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    Shortcut: Ctrl+Enter to print
                  </span>
                </div>
              </div>

              {/* Right: Live 80mm Preview */}
              <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-100 p-4 dark:border-slate-800 dark:bg-slate-950 lg:col-span-5">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Live 80mm Receipt Preview
                </div>
                <div
                  className="ks-receipt-preview w-[302px] rounded border border-slate-300 bg-white px-3 pt-1 pb-3 text-black shadow-md"
                  dangerouslySetInnerHTML={{ __html: previewMainHtml }}
                />
                <style>{`
                  .ks-receipt-preview main.content { margin-top: 0 !important; padding-top: 0 !important; }
                  .ks-receipt-preview table { width: 100%; border-collapse: collapse; margin-top: 0 !important; }
                  .ks-receipt-preview table:first-of-type > tbody > tr:first-child > td,
                  .ks-receipt-preview table:first-of-type > tr:first-child > td { padding-top: 0 !important; margin-top: 0 !important; }
                  .ks-receipt-preview h4 { margin: 4px 0; }
                  .ks-receipt-preview .receipt-label-lg-en { font-size: 13px; }
                  .ks-receipt-preview .receipt-label-md-en { font-size: 11px; }
                  .ks-receipt-preview .receipt-label-sm-en { font-size: 10px; }
                  .ks-receipt-preview .logo-gray { filter: grayscale(100%); max-width: 100%; margin: 0 auto 2px; }
                  .ks-receipt-preview img[src*="qr_code" i],
                  .ks-receipt-preview img[src*="reservation_qr_codes" i],
                  .ks-receipt-preview img[alt*="qr" i],
                  .ks-receipt-preview canvas,
                  .ks-receipt-preview svg { display: none !important; }
                `}</style>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
