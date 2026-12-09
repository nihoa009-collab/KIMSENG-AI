"use client";

import { useEffect, useState } from "react";

interface ExtensionFileEntry {
  name: string;
  content: string;
  encoding?: "utf8" | "base64";
}

interface ExtensionBundlePayload {
  folderName: string;
  version: string;
  files: ExtensionFileEntry[];
}

interface ExtensionDownloadModalProps {
  open: boolean;
  onClose: () => void;
}

interface DirectoryPickerHandle {
  name: string;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<DirectoryPickerHandle>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: string | Uint8Array<ArrayBuffer>) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

type DirectoryPickerFn = (options?: {
  id?: string;
  mode?: "read" | "readwrite";
  startIn?: "desktop" | "documents" | "downloads" | "music" | "pictures" | "videos";
}) => Promise<DirectoryPickerHandle>;

export function ExtensionDownloadModal({ open, onClose }: ExtensionDownloadModalProps) {
  const [bundle, setBundle] = useState<ExtensionBundlePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingFolder, setSavingFolder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedPathNote, setSavedPathNote] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [supportsFolderPicker, setSupportsFolderPicker] = useState(false);

  useEffect(() => {
    setSupportsFolderPicker(
      typeof window !== "undefined" &&
        typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
          "function"
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSavedPathNote(null);

    fetch("/api/extension/download?format=json", { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json()) as ExtensionBundlePayload & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Failed to load extension files (HTTP ${res.status})`);
        }
        if (!cancelled) {
          setBundle(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load extension package.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveFolder = async () => {
    setError(null);
    setSavedPathNote(null);

    const picker = (
      window as unknown as { showDirectoryPicker?: DirectoryPickerFn }
    ).showDirectoryPicker;
    if (typeof picker !== "function") {
      setError("This browser does not support direct folder saving. Please use Download ZIP below.");
      return;
    }

    setSavingFolder(true);
    try {
      let activeBundle = bundle;
      if (!activeBundle) {
        const res = await fetch("/api/extension/download?format=json", { cache: "no-store" });
        const data = (await res.json()) as ExtensionBundlePayload & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || "Failed to fetch extension files.");
        }
        activeBundle = data;
        setBundle(data);
      }

      const parentHandle = await picker({
        id: "ks-driver-print-ext",
        mode: "readwrite",
        startIn: "documents",
      });

      const targetDir = await parentHandle.getDirectoryHandle(activeBundle.folderName, {
        create: true,
      });

      for (const file of activeBundle.files) {
        const fileHandle = await targetDir.getFileHandle(file.name, { create: true });
        const writable = await fileHandle.createWritable();
        if (file.encoding === "base64") {
          const binary = atob(file.content);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          await writable.write(bytes);
        } else {
          await writable.write(file.content);
        }
        await writable.close();
      }

      setSavedPathNote(
        `Saved folder "${activeBundle.folderName}" (v${activeBundle.version}) inside "${parentHandle.name}" — ready for Load unpacked with no unzipping!`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // User cancelled folder selection
        return;
      }
      if (
        err instanceof DOMException &&
        (err.name === "SecurityError" || err.name === "NotAllowedError")
      ) {
        setError(
          "Chrome blocked writing to that protected folder. Please pick your Documents folder (or create a subfolder), or use Download ZIP."
        );
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : "Could not save folder. Try picking Documents or use Download ZIP."
      );
    } finally {
      setSavingFolder(false);
    }
  };

  const handleCopyExtensionsUrl = async () => {
    try {
      await navigator.clipboard.writeText("chrome://extensions");
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback ignored if clipboard denied
    }
  };

  const versionLabel = bundle?.version ? `v${bundle.version}` : "Latest";
  const folderName = bundle?.folderName || "KS-Driver-Print-Extension";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                80mm Driver Print Extension
              </h2>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                {versionLabel}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Install on any teammate&apos;s Chrome or Edge for BookMeBus 80mm driver printing.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            ✕ Close
          </button>
        </div>

        {/* Download Actions */}
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {supportsFolderPicker && (
            <button
              type="button"
              disabled={loading || savingFolder}
              onClick={() => void handleSaveFolder()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
            >
              {savingFolder
                ? "Saving Folder..."
                : `Save Extension Folder (No Unzip)`}
            </button>
          )}

          <a
            href="/api/extension/download?format=zip"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Download ZIP
          </a>
        </div>

        {supportsFolderPicker && (
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Click <strong>Save Extension Folder</strong> → pick <strong>Documents</strong> (or any
            folder) to create{" "}
            <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              {folderName}
            </code>{" "}
            directly—no ZIP extraction needed.
          </p>
        )}

        {savedPathNote && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
            {savedPathNote}
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
            {error}
          </div>
        )}

        {/* 3-Step Chrome Install Guide */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            3-Step Setup in Chrome or Edge
          </div>
          <ol className="mt-2 space-y-2 text-xs text-slate-700 dark:text-slate-300">
            <li className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold">1.</span>
              <span>Open</span>
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-900 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700">
                chrome://extensions
              </code>
              <button
                type="button"
                onClick={() => void handleCopyExtensionsUrl()}
                className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {copiedUrl ? "Copied!" : "Copy"}
              </button>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                (or <code>edge://extensions</code>)
              </span>
            </li>
            <li>
              <span className="font-bold">2.</span> Turn ON <strong>Developer mode</strong>{" "}
              (top-right toggle).
            </li>
            <li>
              <span className="font-bold">3.</span> Click <strong>Load unpacked</strong> and select
              the{" "}
              <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                {folderName}
              </code>{" "}
              folder.{" "}
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                (To update later: save to the same folder, then click <strong>Reload</strong>.)
              </span>
            </li>
          </ol>

          <div className="mt-3 border-t border-slate-200 pt-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <strong>Usage on BookMeBus:</strong> <strong>Double-click</strong> the Print button for
            80mm Driver Print (<code>16px</code> default, no QR, zero top margin);{" "}
            <strong>single-click</strong> prints normally.
          </div>
        </div>

        {bundle && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
            <span>Files included:</span>
            {bundle.files.map((f) => (
              <code
                key={f.name}
                className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                {f.name}
              </code>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
