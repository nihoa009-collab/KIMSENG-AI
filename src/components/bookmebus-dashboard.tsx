"use client";

import { useCallback, useMemo, useState } from "react";
import { BookMeBusCard } from "@/components/bookmebus-card";
import { BookMeBusTransactionList } from "@/components/bookmebus-transaction-list";
import { BOOKMEBUS_BASE_URL } from "@/constants/bookmebus";
import { cn } from "@/lib/utils";
import type {
  BookMeBusAuthStatus,
  BookMeBusQueueItem,
  LiveBookMeBusTransaction,
} from "@/types/bookmebus";

type RightPanelTab = "transactions" | "queue";
type FilterTab = "all" | "queued" | "issues" | "booked";

interface BookMeBusDashboardProps {
  initialBookings: BookMeBusQueueItem[];
  initialAuthStatus: BookMeBusAuthStatus;
  initialTransactions: LiveBookMeBusTransaction[];
  initialTotalTransactionsCount: number;
  initialHiddenTransactionsCount: number;
  initialTransactionsError: string | null;
}

const SAMPLE_12GO_MESSAGE = `Transaction ID: TRXKS-343010

--------------------------

Ticket ID: KS343385
Direction: Phnom Penh - Kampot
Departure: 02-12-2026
Time: 03:30 PM
Boarding: Phnom Penh [HW54+6X7, Phnom Penh]
Arrival: Kampot [J55J+X3R, Krong Kampot]
Number of Seats: 2
Seat Number: 6 ( - ) , 7 ( - ) 
Vehicle Type: Minivan - 15 Seats
Channel: API Integration
By: 12go Integration
Tel: +855979015886`;

const SAMPLE_SIMA_MESSAGE = `Transaction ID: TRXKS-343008

--------------------------

Ticket ID: KS343383
Direction: Phnom Penh - Siem Reap
Departure: 02-12-2026
Time: 04:20 PM
Boarding: Phnom Penh [HW54+6X7, Phnom Penh]
Arrival: Siem Reap [in front of Morodok Watbo restaurant, Street Wat Bo, corner Street 24, Krong Siem Reap]
Number of Seats: 1
Seat Number: 5 (Cambodian - Adult) 
Vehicle Type: Minivan - 15 Seats
Channel: Agency
By: SIMA EXPRESS
Tel: +85599332264`;

export function BookMeBusDashboard({
  initialBookings,
  initialAuthStatus,
  initialTransactions,
  initialTotalTransactionsCount,
  initialHiddenTransactionsCount,
  initialTransactionsError,
}: BookMeBusDashboardProps) {
  const [bookings, setBookings] = useState<BookMeBusQueueItem[]>(initialBookings);
  const [authStatus, setAuthStatus] = useState<BookMeBusAuthStatus>(initialAuthStatus);
  const [transactions, setTransactions] =
    useState<LiveBookMeBusTransaction[]>(initialTransactions);
  const [totalTxCount, setTotalTxCount] = useState(initialTotalTransactionsCount);
  const [hiddenTxCount, setHiddenTxCount] = useState(initialHiddenTransactionsCount);
  const [transactionsError, setTransactionsError] = useState<string | null>(
    initialTransactionsError
  );
  const [isRefreshingTx, setIsRefreshingTx] = useState(false);
  const [highlightNewestTx, setHighlightNewestTx] = useState(false);
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);

  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>("transactions");
  const [rawText, setRawText] = useState("");
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [showBrowser, setShowBrowser] = useState(false);
  const [dryRun, setDryRun] = useState(false);
  const [isSubmittingParse, setIsSubmittingParse] = useState(false);
  const [isConnectingLogin, setIsConnectingLogin] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [loginUsername, setLoginUsername] = useState(initialAuthStatus.usernameHint ?? "");
  const [loginPassword, setLoginPassword] = useState("");
  const [rememberCredentials, setRememberCredentials] = useState(true);
  const [loginModalError, setLoginModalError] = useState<string | null>(null);
  const [runningBatch, setRunningBatch] = useState(false);
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerInfo, setBannerInfo] = useState<string | null>(null);

  const refreshTransactions = useCallback(async (highlight = false) => {
    setIsRefreshingTx(true);
    try {
      const res = await fetch("/api/bookmebus/transactions", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as {
          ok?: boolean;
          transactions?: LiveBookMeBusTransaction[];
          totalCount?: number;
          hiddenCount?: number;
          message?: string;
        };
        if (data.ok) {
          const list = data.transactions ?? [];
          setTransactions(list);
          setTotalTxCount(data.totalCount ?? list.length);
          setHiddenTxCount(data.hiddenCount ?? 0);
          setTransactionsError(null);
          setHighlightNewestTx(highlight);
        } else {
          setTransactionsError(data.message ?? "Could not load BookMeBus reservations.");
        }
      }
    } catch (error) {
      setTransactionsError(
        error instanceof Error ? error.message : "Failed to load BookMeBus reservations."
      );
    } finally {
      setIsRefreshingTx(false);
    }
  }, []);

  const loadInitialData = useCallback(async () => {
    try {
      const [bookingsRes, authRes] = await Promise.all([
        fetch("/api/bookmebus/bookings", { cache: "no-store" }),
        fetch("/api/bookmebus/auth", { cache: "no-store" }),
      ]);
      if (bookingsRes.ok) {
        const data = (await bookingsRes.json()) as { bookings: BookMeBusQueueItem[] };
        setBookings(data.bookings ?? []);
      }
      if (authRes.ok) {
        const authData = (await authRes.json()) as BookMeBusAuthStatus;
        setAuthStatus(authData);
      }
    } catch (error) {
      setBannerError(
        error instanceof Error ? error.message : "Failed to load BookMeBus queue."
      );
    }
  }, []);

  const counts = useMemo(() => {
    let queued = 0;
    let issues = 0;
    let booked = 0;
    for (const item of bookings) {
      if (item.status === "queued" || item.status === "dry_run_ok") queued++;
      if (item.status === "conflict" || item.status === "failed") issues++;
      if (item.status === "booked") booked++;
    }
    return { all: bookings.length, queued, issues, booked };
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    switch (activeTab) {
      case "queued":
        return bookings.filter(
          (b) => b.status === "queued" || b.status === "dry_run_ok" || b.status === "processing"
        );
      case "issues":
        return bookings.filter((b) => b.status === "conflict" || b.status === "failed");
      case "booked":
        return bookings.filter((b) => b.status === "booked");
      default:
        return bookings;
    }
  }, [bookings, activeTab]);

  const readyToApprove = useMemo(
    () =>
      bookings.filter(
        (b) =>
          (b.status === "queued" || b.status === "dry_run_ok") &&
          b.fromId !== null &&
          b.toId !== null &&
          b.agencyId !== null &&
          Boolean(b.bookmebusDate) &&
          Boolean(b.departureTime) &&
          b.seats.length > 0
      ),
    [bookings]
  );

  const executeSingleBooking = useCallback(
    async (id: string): Promise<void> => {
      setBannerError(null);
      setActiveBookingId(id);
      setBookings((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                status: "processing",
                statusMessage: dryRun
                  ? "Checking BookMeBus trip & seats..."
                  : "Holding on BookMeBus...",
              }
            : item
        )
      );

      try {
        const res = await fetch(`/api/bookmebus/bookings/${id}/execute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dryRun, headless: !showBrowser }),
        });
        const data = (await res.json()) as { booking?: BookMeBusQueueItem; error?: string };
        if (data.booking) {
          setBookings((prev) =>
            prev.map((item) => (item.id === id ? data.booking! : item))
          );
          if (data.booking.status === "booked") {
            setBannerInfo(data.booking.statusMessage ?? "Reservation held on BookMeBus.");
            setRightPanelTab("transactions");
            await refreshTransactions(true);
          } else {
            setRightPanelTab("queue");
            if (data.booking.status === "dry_run_ok") {
              setBannerInfo(data.booking.statusMessage ?? "Dry run passed.");
            } else {
              setBannerError(data.booking.statusMessage ?? "BookMeBus hold failed.");
            }
          }
        } else if (!res.ok) {
          setBannerError(data.error ?? "Execution failed.");
          setRightPanelTab("queue");
        }
      } catch (error) {
        setBannerError(
          error instanceof Error ? error.message : "Network error during BookMeBus execution."
        );
        setRightPanelTab("queue");
        await loadInitialData();
      } finally {
        setActiveBookingId(null);
      }
    },
    [dryRun, showBrowser, refreshTransactions, loadInitialData]
  );

  const handleParseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await parseAndMaybeBook(false);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.key !== "Enter") return;

    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart ?? rawText.length;
      const end = target.selectionEnd ?? rawText.length;
      const nextValue = `${rawText.slice(0, start)}\n${rawText.slice(end)}`;
      setRawText(nextValue);
      requestAnimationFrame(() => {
        target.selectionStart = start + 1;
        target.selectionEnd = start + 1;
      });
      return;
    }

    if (!e.shiftKey && !e.altKey) {
      e.preventDefault();
      if (!isSubmittingParse && !isAnyAutomationBusy && rawText.trim()) {
        void parseAndMaybeBook(true);
      }
    }
  };

  const parseAndMaybeBook = async (autoBookImmediately: boolean) => {
    setBannerError(null);
    setBannerInfo(null);
    if (!rawText.trim()) return;

    setIsSubmittingParse(true);
    try {
      const res = await fetch("/api/bookmebus/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText }),
      });
      const data = (await res.json()) as {
        added?: BookMeBusQueueItem[];
        bookings?: BookMeBusQueueItem[];
        error?: string;
      };
      if (!res.ok) {
        setBannerError(data.error ?? "Failed to parse booking text.");
        return;
      }
      const addedItems = data.added ?? [];
      setBookings(data.bookings ?? []);
      setRawText("");

      if (autoBookImmediately && addedItems.length > 0) {
        setRunningBatch(true);
        try {
          for (const item of addedItems) {
            await executeSingleBooking(item.id);
          }
        } finally {
          setRunningBatch(false);
        }
      } else {
        setRightPanelTab("queue");
        setBannerInfo(`Added ${addedItems.length} booking(s) to BookMeBus queue.`);
      }
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : "Network error while parsing.");
    } finally {
      setIsSubmittingParse(false);
    }
  };

  const handleOpenLoginModal = () => {
    setLoginModalError(null);
    if (!loginUsername && authStatus.usernameHint) {
      setLoginUsername(authStatus.usernameHint);
    }
    setShowLoginModal(true);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginModalError(null);
    setBannerError(null);
    setIsConnectingLogin(true);
    try {
      const res = await fetch("/api/bookmebus/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: loginUsername.trim(),
          password: loginPassword,
          rememberCredentials,
        }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        message?: string;
        status?: BookMeBusAuthStatus;
      };
      if (data.status) setAuthStatus(data.status);
      if (res.ok && data.authenticated) {
        setShowLoginModal(false);
        setLoginPassword("");
        setBannerInfo(data.message ?? "Connected to BookMeBus.");
        await refreshTransactions(false);
      } else {
        setLoginModalError(data.message ?? "Invalid BookMeBus username or password.");
      }
    } catch (error) {
      setLoginModalError(
        error instanceof Error ? error.message : "Network error while signing in."
      );
    } finally {
      setIsConnectingLogin(false);
    }
  };

  const handleDisconnectSession = async () => {
    setLoginModalError(null);
    setIsConnectingLogin(true);
    try {
      const res = await fetch("/api/bookmebus/auth", { method: "DELETE" });
      const data = (await res.json()) as { status?: BookMeBusAuthStatus };
      if (data.status) setAuthStatus(data.status);
      setLoginPassword("");
      setTransactions([]);
      setTotalTxCount(0);
      setHiddenTxCount(0);
      setBannerInfo("Disconnected BookMeBus session.");
    } catch (error) {
      setLoginModalError(
        error instanceof Error ? error.message : "Failed to disconnect session."
      );
    } finally {
      setIsConnectingLogin(false);
    }
  };

  const handleApproveAll = async () => {
    if (readyToApprove.length === 0) return;
    setRunningBatch(true);
    setBannerError(null);
    try {
      for (const item of readyToApprove) {
        await executeSingleBooking(item.id);
      }
    } finally {
      setRunningBatch(false);
    }
  };

  const handleSaveEdit = async (
    id: string,
    patch: {
      fromId: number | null;
      toId: number | null;
      bookmebusDate: string;
      departureTime: string;
      seats: string[];
      agencyId: number | null;
      description: string;
      phoneRaw: string;
    }
  ) => {
    setBannerError(null);
    const res = await fetch(`/api/bookmebus/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = (await res.json()) as { booking?: BookMeBusQueueItem; error?: string };
    if (!res.ok || !data.booking) {
      setBannerError(data.error ?? "Failed to update BookMeBus booking.");
      return;
    }
    setBookings((prev) => prev.map((b) => (b.id === id ? data.booking! : b)));
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/bookmebus/bookings/${id}`, { method: "DELETE" });
    if (res.ok) {
      setBookings((prev) => prev.filter((b) => b.id !== id));
    }
  };

  const handleClearCompleted = async () => {
    const res = await fetch("/api/bookmebus/bookings?scope=completed", {
      method: "DELETE",
    });
    if (res.ok) {
      const data = (await res.json()) as {
        removed?: number;
        bookings: BookMeBusQueueItem[];
      };
      setBookings(data.bookings ?? []);
      setBannerInfo(`Cleared ${data.removed ?? 0} held booking(s).`);
    }
  };

  const handleClearAllHistory = async () => {
    const res = await fetch("/api/bookmebus/bookings?scope=all", { method: "DELETE" });
    if (res.ok) {
      const data = (await res.json()) as {
        removed?: number;
        bookings: BookMeBusQueueItem[];
      };
      setBookings(data.bookings ?? []);
      setConfirmClearQueue(false);
      setBannerInfo(`Cleared ${data.removed ?? 0} BookMeBus booking(s) from history.`);
    }
  };

  const handleClearTransactionHistory = async () => {
    setIsRefreshingTx(true);
    try {
      const res = await fetch("/api/bookmebus/transactions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reservationNos: transactions.map((tx) => tx.reservationNo),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          transactions?: LiveBookMeBusTransaction[];
          totalCount?: number;
          hiddenCount?: number;
        };
        setTransactions(data.transactions ?? []);
        setTotalTxCount(data.totalCount ?? 0);
        setHiddenTxCount(data.hiddenCount ?? 0);
        setHighlightNewestTx(false);
        setBannerInfo("Cleared BookMeBus reservation history from this dashboard.");
      }
    } finally {
      setIsRefreshingTx(false);
    }
  };

  const handleRestoreTransactionHistory = async () => {
    setIsRefreshingTx(true);
    try {
      const res = await fetch("/api/bookmebus/transactions?action=restore", {
        method: "DELETE",
      });
      if (res.ok) {
        const data = (await res.json()) as {
          transactions?: LiveBookMeBusTransaction[];
          totalCount?: number;
          hiddenCount?: number;
        };
        setTransactions(data.transactions ?? []);
        setTotalTxCount(data.totalCount ?? 0);
        setHiddenTxCount(data.hiddenCount ?? 0);
      }
    } finally {
      setIsRefreshingTx(false);
    }
  };

  const isAnyAutomationBusy = runningBatch || activeBookingId !== null || isConnectingLogin;

  return (
    <div>
      {/* Sub-header controls for BookMeBus */}
      <div className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div>
            <h2 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-white">
              BookMeBus Agency Auto-Hold
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              12go → <span className="font-semibold">SUNWAY</span> • SIMA →{" "}
              <span className="font-semibold">SIMA</span> • Foreign Tel → Hold{" "}
              <span className="font-mono">012786000</span> then Edit
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800">
              <input
                type="checkbox"
                checked={showBrowser}
                onChange={(e) => setShowBrowser(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-blue-600"
              />
              Show Browser Window
            </label>

            <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-teal-600"
              />
              Dry Run (Check Seats Only)
            </label>

            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
                  authStatus.hasSavedSession || authStatus.hasEnvCredentials
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300"
                    : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
                )}
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    authStatus.hasSavedSession || authStatus.hasEnvCredentials
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                  )}
                />
                {authStatus.hasSavedSession
                  ? `Connected${authStatus.usernameHint ? ` (${authStatus.usernameHint})` : ""}`
                  : authStatus.hasEnvCredentials || authStatus.hasSavedCredentials
                    ? "Auto-Login Ready"
                    : "Not Logged In"}
              </span>

              <button
                type="button"
                disabled={isAnyAutomationBusy}
                onClick={handleOpenLoginModal}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                {authStatus.hasSavedSession ? "Reconnect / Switch" : "Login / Connect BookMeBus"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        {bannerError && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800 sm:text-sm dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              className="ml-4 text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {bannerInfo && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 sm:text-sm dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
            <span>{bannerInfo}</span>
            <button
              type="button"
              onClick={() => setBannerInfo(null)}
              className="ml-4 text-xs font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
          {/* Left: Input Information */}
          <section className="md:col-span-5">
            <form
              onSubmit={handleParseSubmit}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Input Booking Information
                </h2>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRawText(SAMPLE_12GO_MESSAGE)}
                    className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    12go Sample
                  </button>
                  <button
                    type="button"
                    onClick={() => setRawText(SAMPLE_SIMA_MESSAGE)}
                    className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    SIMA Sample
                  </button>
                </div>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Paste Kimseng ticket text (`Ticket ID`, `Direction`, `Departure`, `Time`, `Seat
                Number`, `By`, `Tel`). Always selects Ticket type = Agency &amp; clicks Hold.
              </p>

              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
                rows={15}
                placeholder={SAMPLE_12GO_MESSAGE}
                className="mt-3 w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600"
              />
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Press <kbd className="rounded border border-slate-300 px-1 py-0.5 font-mono text-[10px] dark:border-slate-700">Enter</kbd> to Execute Task &middot;{" "}
                <kbd className="rounded border border-slate-300 px-1 py-0.5 font-mono text-[10px] dark:border-slate-700">Ctrl+Enter</kbd> for a new line
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmittingParse || isAnyAutomationBusy || !rawText.trim()}
                  onClick={() => void parseAndMaybeBook(true)}
                  className={cn(
                    "flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50",
                    dryRun ? "bg-teal-600 hover:bg-teal-700" : "bg-amber-600 hover:bg-amber-700"
                  )}
                >
                  {isSubmittingParse || runningBatch ? "Executing..." : "Execute Task"}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingParse || !rawText.trim()}
                  className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Add to Queue
                </button>
                {rawText && (
                  <button
                    type="button"
                    onClick={() => setRawText("")}
                    className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Clear
                  </button>
                )}
              </div>
            </form>
          </section>

          {/* Right: Live Reservations & BookMeBus Queue */}
          <section className="md:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("transactions")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                      rightPanelTab === "transactions"
                        ? "bg-amber-600 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    )}
                  >
                    Live Reservations ({transactions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("queue")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                      rightPanelTab === "queue"
                        ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    )}
                  >
                    BookMeBus Queue ({counts.all})
                    {counts.issues > 0 && (
                      <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {counts.issues}
                      </span>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {rightPanelTab === "transactions" && transactions.length > 0 && (
                    <button
                      type="button"
                      disabled={isRefreshingTx}
                      onClick={() => void handleClearTransactionHistory()}
                      className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    >
                      Clear History
                    </button>
                  )}
                  {rightPanelTab === "transactions" && hiddenTxCount > 0 && (
                    <button
                      type="button"
                      disabled={isRefreshingTx}
                      onClick={() => void handleRestoreTransactionHistory()}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Restore All ({totalTxCount})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRefreshingTx}
                    onClick={() => void refreshTransactions(false)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {isRefreshingTx ? "Refreshing..." : "↻ Refresh"}
                  </button>
                  <a
                    href={`${BOOKMEBUS_BASE_URL}/en/admin/reservations?cur_code=usd`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-slate-800"
                  >
                    BookMeBus List ↗
                  </a>
                </div>
              </div>

              {rightPanelTab === "transactions" ? (
                <div className="mt-4">
                  <BookMeBusTransactionList
                    transactions={transactions}
                    totalCount={totalTxCount}
                    hiddenCount={hiddenTxCount}
                    errorMessage={transactionsError}
                    isRefreshing={isRefreshingTx}
                    highlightNewest={highlightNewestTx}
                    isConnected={authStatus.hasSavedSession || authStatus.hasSavedCredentials}
                    onOpenLogin={handleOpenLoginModal}
                    onRestoreAll={() => void handleRestoreTransactionHistory()}
                  />
                </div>
              ) : (
                <div className="mt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ["all", `All (${counts.all})`],
                          ["queued", `Pending (${counts.queued})`],
                          ["issues", `Issues (${counts.issues})`],
                          ["booked", `On Hold (${counts.booked})`],
                        ] as const
                      ).map(([tabKey, label]) => (
                        <button
                          key={tabKey}
                          type="button"
                          onClick={() => setActiveTab(tabKey)}
                          className={cn(
                            "rounded-lg px-2.5 py-1 text-xs font-semibold transition",
                            activeTab === tabKey
                              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {counts.booked > 0 && !confirmClearQueue && (
                        <button
                          type="button"
                          disabled={isAnyAutomationBusy}
                          onClick={() => void handleClearCompleted()}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Clear Held
                        </button>
                      )}

                      {counts.all > 0 &&
                        (confirmClearQueue ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isAnyAutomationBusy}
                              onClick={() => void handleClearAllHistory()}
                              className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              Confirm Clear All ({counts.all})
                            </button>
                            <button
                              type="button"
                              disabled={isAnyAutomationBusy}
                              onClick={() => setConfirmClearQueue(false)}
                              className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isAnyAutomationBusy}
                            onClick={() => setConfirmClearQueue(true)}
                            className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                          >
                            Clear History
                          </button>
                        ))}

                      <button
                        type="button"
                        disabled={isAnyAutomationBusy || readyToApprove.length === 0}
                        onClick={() => void handleApproveAll()}
                        className={cn(
                          "rounded-lg px-3 py-1 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50",
                          dryRun
                            ? "bg-teal-600 hover:bg-teal-700"
                            : "bg-amber-600 hover:bg-amber-700"
                        )}
                      >
                        {runningBatch
                          ? "Running Queue..."
                          : dryRun
                            ? `Dry Run All (${readyToApprove.length})`
                            : `Hold All (${readyToApprove.length})`}
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 space-y-3">
                    {filteredBookings.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        No bookings in this view. Paste a Kimseng notification on the left to hold
                        on BookMeBus.
                      </div>
                    ) : (
                      filteredBookings.map((booking) => (
                        <BookMeBusCard
                          key={booking.id}
                          booking={booking}
                          dryRun={dryRun}
                          isBusy={isAnyAutomationBusy}
                          onExecute={executeSingleBooking}
                          onSaveEdit={handleSaveEdit}
                          onDelete={handleDelete}
                        />
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>

      {/* BookMeBus Login Modal */}
      {showLoginModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bmb-login-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="bmb-login-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  Connect BookMeBus Admin
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Sign in with your <span className="font-mono">kimsengexpress.bookmebus.com</span>{" "}
                  account. Credentials stay locally on this PC only.
                </p>
              </div>
              <button
                type="button"
                disabled={isConnectingLogin}
                onClick={() => setShowLoginModal(false)}
                className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            {loginModalError && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                {loginModalError}
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="mt-4 space-y-3">
              <label className="block text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Username</span>
                <input
                  type="text"
                  required
                  autoFocus
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="visal_kimseng"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Password</span>
                <input
                  type="password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter Password"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={rememberCredentials}
                  onChange={(e) => setRememberCredentials(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-amber-600"
                />
                Keep me signed in (auto-reconnect if session expires)
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {authStatus.hasSavedSession ? (
                  <button
                    type="button"
                    disabled={isConnectingLogin}
                    onClick={() => void handleDisconnectSession()}
                    className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    Logout
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isConnectingLogin}
                    onClick={() => setShowLoginModal(false)}
                    className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isConnectingLogin}
                    className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {isConnectingLogin ? "Signing in..." : "Sign In to BookMeBus"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
