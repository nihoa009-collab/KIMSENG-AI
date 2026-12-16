"use client";

import { useCallback, useMemo, useState } from "react";
import { BoardingWorkspace } from "@/components/boarding-workspace";
import { BookingCard } from "@/components/booking-card";
import { BookMeBusCard } from "@/components/bookmebus-card";
import { BookMeBusTransactionList } from "@/components/bookmebus-transaction-list";
import { ExtensionDownloadModal } from "@/components/extension-download-modal";
import { TransactionList } from "@/components/transaction-list";
import { VoiceAnnounceWorkspace } from "@/components/voice-announce-workspace";
import type { AuthStatusResponse } from "@/components/booking-dashboard";
import {
  BOOKMEBUS_BASE_URL,
  getBookMeBusLocationName,
  resolveBookMeBusLocationId,
} from "@/constants/bookmebus";
import { KIMSENG_BASE_URL } from "@/constants/routes";
import { buildBoardingUrlFromLiveRow } from "@/lib/bookmebus-parser";
import type { DatabaseStorageStats, PruneDatabaseResult } from "@/lib/db";
import { detectInputSummary } from "@/lib/input-detector";
import { normalizeDepartureTime } from "@/lib/parser";
import { cn } from "@/lib/utils";
import type { BookingQueueItem, LiveKimsengTransaction } from "@/types/booking";
import type {
  BookMeBusAuthStatus,
  BookMeBusQueueItem,
  LiveBookMeBusTransaction,
} from "@/types/bookmebus";

type RightPanelTab = "kimseng_live" | "bookmebus_live" | "queue";
type FilterTab = "all" | "queued" | "issues" | "booked";

export interface UnifiedDashboardProps {
  kimsengProps: {
    initialBookings: BookingQueueItem[];
    initialAuthStatus: AuthStatusResponse;
    initialTransactions: LiveKimsengTransaction[];
    initialTotalTransactionsCount: number;
    initialHiddenTransactionsCount: number;
    initialTransactionsError: string | null;
  };
  bookMeBusProps: {
    initialBookings: BookMeBusQueueItem[];
    initialAuthStatus: BookMeBusAuthStatus;
    initialTransactions: LiveBookMeBusTransaction[];
    initialTotalTransactionsCount: number;
    initialHiddenTransactionsCount: number;
    initialTransactionsError: string | null;
  };
  initialDbStats?: DatabaseStorageStats;
  initialTodayDates: { bookmebusDate: string; isoDate: string };
}

type MergedQueueEntry =
  | { portal: "kimseng"; item: BookingQueueItem }
  | { portal: "bookmebus"; item: BookMeBusQueueItem };

export function UnifiedDashboard({
  kimsengProps,
  bookMeBusProps,
  initialDbStats,
  initialTodayDates,
}: UnifiedDashboardProps) {
  const [activeTopView, setActiveTopView] = useState<"booking" | "boarding" | "voice">("booking");
  const [boardingNav, setBoardingNav] = useState(() => ({
    originId: 1,
    destinationId: 6,
    bookmebusDate: initialTodayDates.bookmebusDate,
    isoDate: initialTodayDates.isoDate,
    timeHint: "",
    keyNonce: 0,
  }));
  const [voiceNav, setVoiceNav] = useState({
    originName: "Phnom Penh",
    destinationName: "Kampot",
    departureTime: "09:00 AM",
    plateNumber: "2AK 57-01",
    keyNonce: 0,
  });
  const [rawText, setRawText] = useState("");
  const [dryRun, setDryRun] = useState(false);
  const [showBrowser, setShowBrowser] = useState(false);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>("kimseng_live");
  const [queueFilter, setQueueFilter] = useState<FilterTab>("all");

  // Kimseng state
  const [ksBookings, setKsBookings] = useState<BookingQueueItem[]>(kimsengProps.initialBookings);
  const [ksAuth, setKsAuth] = useState<AuthStatusResponse>(kimsengProps.initialAuthStatus);
  const [ksTx, setKsTx] = useState<LiveKimsengTransaction[]>(kimsengProps.initialTransactions);
  const [ksTotalTx, setKsTotalTx] = useState(kimsengProps.initialTotalTransactionsCount);
  const [ksHiddenTx, setKsHiddenTx] = useState(kimsengProps.initialHiddenTransactionsCount);
  const [ksTxError, setKsTxError] = useState<string | null>(
    kimsengProps.initialTransactionsError
  );
  const [ksHighlightTx, setKsHighlightTx] = useState(false);

  // BookMeBus state
  const [bmbBookings, setBmbBookings] = useState<BookMeBusQueueItem[]>(
    bookMeBusProps.initialBookings
  );
  const [bmbAuth, setBmbAuth] = useState<BookMeBusAuthStatus>(bookMeBusProps.initialAuthStatus);
  const [bmbTx, setBmbTx] = useState<LiveBookMeBusTransaction[]>(
    bookMeBusProps.initialTransactions
  );
  const [bmbTotalTx, setBmbTotalTx] = useState(bookMeBusProps.initialTotalTransactionsCount);
  const [bmbHiddenTx, setBmbHiddenTx] = useState(bookMeBusProps.initialHiddenTransactionsCount);
  const [bmbTxError, setBmbTxError] = useState<string | null>(
    bookMeBusProps.initialTransactionsError
  );
  const [bmbHighlightTx, setBmbHighlightTx] = useState(false);

  // Shared UI & execution state
  const [isSubmittingParse, setIsSubmittingParse] = useState(false);
  const [runningBatch, setRunningBatch] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [isRefreshingTx, setIsRefreshingTx] = useState(false);
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerInfo, setBannerInfo] = useState<string | null>(null);
  const [showExtensionModal, setShowExtensionModal] = useState(false);
  const [dbStats, setDbStats] = useState<DatabaseStorageStats | undefined>(initialDbStats);
  const [isPruningDb, setIsPruningDb] = useState(false);

  // Kimseng login modal
  const [showKsLoginModal, setShowKsLoginModal] = useState(false);
  const [ksLoginEmail, setKsLoginEmail] = useState(kimsengProps.initialAuthStatus.emailHint ?? "");
  const [ksLoginPassword, setKsLoginPassword] = useState("");
  const [ksRemember, setKsRemember] = useState(true);
  const [ksConnecting, setKsConnecting] = useState(false);
  const [ksModalError, setKsModalError] = useState<string | null>(null);

  // BookMeBus login modal
  const [showBmbLoginModal, setShowBmbLoginModal] = useState(false);
  const [bmbUsername, setBmbUsername] = useState(
    bookMeBusProps.initialAuthStatus.usernameHint ?? ""
  );
  const [bmbPassword, setBmbPassword] = useState("");
  const [bmbRemember, setBmbRemember] = useState(true);
  const [bmbConnecting, setBmbConnecting] = useState(false);
  const [bmbModalError, setBmbModalError] = useState<string | null>(null);

  const detectedSummary = useMemo(() => detectInputSummary(rawText), [rawText]);

  const detectionBadge = useMemo(() => {
    if (!rawText.trim()) {
      return {
        text: "Auto-Detect Ready",
        className:
          "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
      };
    }

    const { kimsengChunks, bookmebusChunks } = detectedSummary;
    if (kimsengChunks.length === 0 && bookmebusChunks.length === 0) {
      return {
        text: "Unrecognized format",
        className:
          "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300",
      };
    }

    if (kimsengChunks.length > 0 && bookmebusChunks.length > 0) {
      return {
        text: `→ Kimseng (${kimsengChunks.length}) + BookMeBus (${bookmebusChunks.length})`,
        className:
          "border-purple-200 bg-purple-50 text-purple-800 dark:border-purple-900 dark:bg-purple-950/60 dark:text-purple-200",
      };
    }

    if (kimsengChunks.length > 0) {
      const formats = new Set(kimsengChunks.map((c) => c.format));
      const formatLabel =
        formats.size > 1
          ? "Mixed"
          : formats.has("kimseng_reservation")
            ? "Reservation"
            : "Telegram";
      const countSuffix = kimsengChunks.length > 1 ? ` ×${kimsengChunks.length}` : "";
      return {
        text: `→ Kimseng Express (${formatLabel})${countSuffix}`,
        className:
          "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-200",
      };
    }

    const redBusCount = bookmebusChunks.filter(
      (c) => c.format === "bookmebus_redbus_phone"
    ).length;
    if (redBusCount === bookmebusChunks.length) {
      const countSuffix = redBusCount > 1 ? ` ×${redBusCount}` : "";
      return {
        text: `→ BookMeBus (redBus Phone Update)${countSuffix}`,
        className:
          "border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-900 dark:bg-cyan-950/60 dark:text-cyan-200",
      };
    }

    const hints = Array.from(
      new Set(bookmebusChunks.map((c) => c.agencyHint).filter((v): v is string => Boolean(v)))
    );
    const agencyLabel = hints.length > 0 ? ` (${hints.join(", ")})` : "";
    const countSuffix = bookmebusChunks.length > 1 ? ` ×${bookmebusChunks.length}` : "";
    return {
      text: `→ BookMeBus${agencyLabel}${countSuffix}`,
      className:
        "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200",
    };
  }, [rawText, detectedSummary]);

  const isAnyAutomationBusy =
    runningBatch || activeKey !== null || ksConnecting || bmbConnecting;

  const refreshKsTransactions = useCallback(async (highlightFirst = false) => {
    setIsRefreshingTx(true);
    try {
      const res = await fetch("/api/transactions");
      const data = (await res.json()) as {
        ok?: boolean;
        transactions?: LiveKimsengTransaction[];
        totalCount?: number;
        hiddenCount?: number;
        message?: string;
      };
      setKsTx(data.transactions ?? []);
      setKsTotalTx(data.totalCount ?? (data.transactions ?? []).length);
      setKsHiddenTx(data.hiddenCount ?? 0);
      setKsTxError(data.ok === false ? (data.message ?? "Failed to fetch transactions.") : null);
      if (highlightFirst) {
        setKsHighlightTx(true);
        window.setTimeout(() => setKsHighlightTx(false), 6000);
      }
    } catch (error) {
      setKsTxError(error instanceof Error ? error.message : "Failed to refresh Kimseng live.");
    } finally {
      setIsRefreshingTx(false);
    }
  }, []);

  const refreshBmbTransactions = useCallback(async (highlightFirst = false) => {
    setIsRefreshingTx(true);
    try {
      const res = await fetch("/api/bookmebus/transactions");
      const data = (await res.json()) as {
        ok?: boolean;
        transactions?: LiveBookMeBusTransaction[];
        totalCount?: number;
        hiddenCount?: number;
        message?: string;
      };
      setBmbTx(data.transactions ?? []);
      setBmbTotalTx(data.totalCount ?? (data.transactions ?? []).length);
      setBmbHiddenTx(data.hiddenCount ?? 0);
      setBmbTxError(
        data.ok === false ? (data.message ?? "Failed to fetch BookMeBus reservations.") : null
      );
      if (highlightFirst) {
        setBmbHighlightTx(true);
        window.setTimeout(() => setBmbHighlightTx(false), 6000);
      }
    } catch (error) {
      setBmbTxError(
        error instanceof Error ? error.message : "Failed to refresh BookMeBus reservations."
      );
    } finally {
      setIsRefreshingTx(false);
    }
  }, []);

  const reloadQueues = useCallback(async () => {
    const [ksRes, bmbRes] = await Promise.all([
      fetch("/api/bookings").catch(() => null),
      fetch("/api/bookmebus/bookings").catch(() => null),
    ]);
    if (ksRes?.ok) {
      const data = (await ksRes.json()) as { bookings?: BookingQueueItem[] };
      if (data.bookings) setKsBookings(data.bookings);
    }
    if (bmbRes?.ok) {
      const data = (await bmbRes.json()) as { bookings?: BookMeBusQueueItem[] };
      if (data.bookings) setBmbBookings(data.bookings);
    }
  }, []);

  const mergedQueue = useMemo<MergedQueueEntry[]>(() => {
    const all: MergedQueueEntry[] = [
      ...ksBookings.map((item) => ({ portal: "kimseng" as const, item })),
      ...bmbBookings.map((item) => ({ portal: "bookmebus" as const, item })),
    ];
    return all.sort(
      (a, b) => new Date(b.item.createdAt).getTime() - new Date(a.item.createdAt).getTime()
    );
  }, [ksBookings, bmbBookings]);

  const queueCounts = useMemo(
    () => ({
      all: mergedQueue.length,
      queued: mergedQueue.filter((e) => e.item.status === "queued").length,
      booked: mergedQueue.filter((e) => e.item.status === "booked").length,
      issues: mergedQueue.filter(
        (e) => e.item.status === "conflict" || e.item.status === "failed"
      ).length,
    }),
    [mergedQueue]
  );

  const filteredQueue = useMemo(() => {
    if (queueFilter === "queued") return mergedQueue.filter((e) => e.item.status === "queued");
    if (queueFilter === "booked") return mergedQueue.filter((e) => e.item.status === "booked");
    if (queueFilter === "issues") {
      return mergedQueue.filter(
        (e) => e.item.status === "conflict" || e.item.status === "failed"
      );
    }
    return mergedQueue;
  }, [mergedQueue, queueFilter]);

  const readyToApprove = useMemo(
    () =>
      mergedQueue.filter((entry) => {
        if (entry.item.status === "booked" || entry.item.status === "processing") return false;
        if (entry.portal === "kimseng") {
          const b = entry.item;
          return (
            b.fromId !== null &&
            b.toId !== null &&
            Boolean(b.kimsengDate) &&
            Boolean(b.departureTime) &&
            b.seats.length > 0
          );
        }
        const b = entry.item;
        if (b.taskType === "edit_phone") {
          return Boolean(b.ticketId.trim()) && Boolean(b.phoneRaw.trim());
        }
        return (
          b.fromId !== null &&
          b.toId !== null &&
          Boolean(b.bookmebusDate) &&
          Boolean(b.departureTime) &&
          b.seats.length > 0 &&
          b.agencyId !== null
        );
      }),
    [mergedQueue]
  );

  const executeSingleKimseng = useCallback(
    async (
      id: string,
      options: { manageTab?: boolean; deferRefresh?: boolean } = {}
    ): Promise<BookingQueueItem["status"] | null> => {
      const manageTab = options.manageTab ?? true;
      const deferRefresh = options.deferRefresh ?? false;
      setActiveKey(`kimseng:${id}`);
      setBannerError(null);
      setBannerInfo(null);
      setKsBookings((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                status: "processing",
                conflictDetails: undefined,
                statusMessage: dryRun
                  ? "Checking schedule and seat availability..."
                  : "Booking on admin.kimsengexpress.com...",
              }
            : b
        )
      );

      try {
        const res = await fetch(`/api/bookings/${id}/execute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dryRun, headless: !showBrowser }),
        });
        const data = (await res.json()) as { booking?: BookingQueueItem; error?: string };
        if (data.booking) {
          setKsBookings((prev) => prev.map((b) => (b.id === id ? data.booking! : b)));
          if (data.booking.status === "booked") {
            setBannerInfo(data.booking.statusMessage ?? "Ticket booked on Kimseng Express!");
            if (manageTab) setRightPanelTab("kimseng_live");
            if (!deferRefresh) void refreshKsTransactions(true);
          } else {
            if (manageTab) setRightPanelTab("queue");
            if (data.booking.status === "dry_run_ok") {
              setBannerInfo(data.booking.statusMessage ?? "Dry run passed.");
            } else {
              setBannerError(data.booking.statusMessage ?? "Kimseng booking did not complete.");
            }
          }
          return data.booking.status;
        }
        if (!res.ok) {
          setBannerError(data.error ?? "Kimseng execution failed.");
          if (manageTab) setRightPanelTab("queue");
        }
        return "failed";
      } catch (error) {
        setBannerError(
          error instanceof Error ? error.message : "Network error during Kimseng execution."
        );
        if (manageTab) setRightPanelTab("queue");
        await reloadQueues();
        return "failed";
      } finally {
        setActiveKey(null);
      }
    },
    [dryRun, showBrowser, refreshKsTransactions, reloadQueues]
  );

  const executeSingleBookMeBus = useCallback(
    async (
      id: string,
      options: {
        manageTab?: boolean;
        deferRefresh?: boolean;
        taskType?: BookMeBusQueueItem["taskType"];
      } = {}
    ): Promise<BookMeBusQueueItem["status"] | null> => {
      const manageTab = options.manageTab ?? true;
      const deferRefresh = options.deferRefresh ?? false;
      const isPhoneEdit = options.taskType === "edit_phone";
      setActiveKey(`bookmebus:${id}`);
      setBannerError(null);
      setBannerInfo(null);
      setBmbBookings((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                status: "processing",
                statusMessage: dryRun
                  ? b.taskType === "edit_phone" || isPhoneEdit
                    ? "Looking up reservation PNR and checking phone..."
                    : "Checking BookMeBus schedule, agency & seat availability..."
                  : b.taskType === "edit_phone" || isPhoneEdit
                    ? "Updating client phone on kimsengexpress.bookmebus.com..."
                    : "Holding seat(s) on kimsengexpress.bookmebus.com...",
              }
            : b
        )
      );

      try {
        const res = await fetch(`/api/bookmebus/bookings/${id}/execute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dryRun, headless: !showBrowser }),
        });
        const data = (await res.json()) as {
          booking?: BookMeBusQueueItem;
          error?: string;
        };
        if (data.booking) {
          setBmbBookings((prev) => prev.map((b) => (b.id === id ? data.booking! : b)));
          if (data.booking.status === "booked") {
            setBannerInfo(
              data.booking.statusMessage ??
                (data.booking.taskType === "edit_phone"
                  ? "Updated reservation phone on BookMeBus!"
                  : "Held ticket on BookMeBus!")
            );
            if (manageTab) setRightPanelTab("bookmebus_live");
            if (!deferRefresh) void refreshBmbTransactions(true);
          } else {
            if (manageTab) setRightPanelTab("queue");
            if (data.booking.status === "dry_run_ok") {
              setBannerInfo(data.booking.statusMessage ?? "BookMeBus dry run passed.");
            } else {
              setBannerError(
                data.booking.statusMessage ??
                  (data.booking.taskType === "edit_phone"
                    ? "BookMeBus phone update did not complete."
                    : "BookMeBus hold did not complete.")
              );
            }
          }
          return data.booking.status;
        }
        if (!res.ok) {
          setBannerError(data.error ?? "BookMeBus execution failed.");
          if (manageTab) setRightPanelTab("queue");
        }
        return "failed";
      } catch (error) {
        setBannerError(
          error instanceof Error ? error.message : "Network error during BookMeBus execution."
        );
        if (manageTab) setRightPanelTab("queue");
        await reloadQueues();
        return "failed";
      } finally {
        setActiveKey(null);
      }
    },
    [dryRun, showBrowser, refreshBmbTransactions, reloadQueues]
  );

  const parseAndMaybeExecute = async (autoExecute: boolean) => {
    setBannerError(null);
    setBannerInfo(null);
    if (!rawText.trim()) return;

    const { kimsengChunks, bookmebusChunks } = detectInputSummary(rawText);
    if (kimsengChunks.length === 0 && bookmebusChunks.length === 0) {
      setBannerError(
        "Could not detect booking format. Paste a Telegram booking, BookMeBus Reservation Detail, 12go/SIMA Ticket, or redBus Phone Update."
      );
      return;
    }

    setIsSubmittingParse(true);
    try {
      const addedKimseng: BookingQueueItem[] = [];
      const addedBookMeBus: BookMeBusQueueItem[] = [];
      const parseErrors: string[] = [];

      const [ksParseResult, bmbParseResult] = await Promise.all([
        kimsengChunks.length > 0
          ? fetch("/api/bookings", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                rawText: kimsengChunks.map((c) => c.text).join("\n\n"),
                skipList: true,
              }),
            }).then(async (res) => ({
              ok: res.ok,
              data: (await res.json()) as {
                added?: BookingQueueItem[];
                bookings?: BookingQueueItem[];
                error?: string;
              },
            }))
          : Promise.resolve(null),
        bookmebusChunks.length > 0
          ? fetch("/api/bookmebus/bookings", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                rawText: bookmebusChunks.map((c) => c.text).join("\n\n"),
                skipList: true,
              }),
            }).then(async (res) => ({
              ok: res.ok,
              data: (await res.json()) as {
                added?: BookMeBusQueueItem[];
                bookings?: BookMeBusQueueItem[];
                error?: string;
              },
            }))
          : Promise.resolve(null),
      ]);

      if (ksParseResult) {
        if (!ksParseResult.ok) {
          parseErrors.push(ksParseResult.data.error ?? "Failed to parse Kimseng booking.");
        } else {
          if (ksParseResult.data.bookings) {
            setKsBookings(ksParseResult.data.bookings);
          } else if (ksParseResult.data.added && ksParseResult.data.added.length > 0) {
            const incoming = ksParseResult.data.added;
            setKsBookings((prev) => {
              const incomingIds = new Set(incoming.map((b) => b.id));
              return [...incoming, ...prev.filter((b) => !incomingIds.has(b.id))];
            });
          }
          if (ksParseResult.data.added) addedKimseng.push(...ksParseResult.data.added);
        }
      }

      if (bmbParseResult) {
        if (!bmbParseResult.ok) {
          parseErrors.push(bmbParseResult.data.error ?? "Failed to parse BookMeBus ticket.");
        } else {
          if (bmbParseResult.data.bookings) {
            setBmbBookings(bmbParseResult.data.bookings);
          } else if (bmbParseResult.data.added && bmbParseResult.data.added.length > 0) {
            const incoming = bmbParseResult.data.added;
            setBmbBookings((prev) => {
              const incomingIds = new Set(incoming.map((b) => b.id));
              return [...incoming, ...prev.filter((b) => !incomingIds.has(b.id))];
            });
          }
          if (bmbParseResult.data.added) addedBookMeBus.push(...bmbParseResult.data.added);
        }
      }

      if (addedKimseng.length === 0 && addedBookMeBus.length === 0) {
        setBannerError(parseErrors.join(" ") || "Failed to parse input.");
        return;
      }

      if (parseErrors.length > 0) {
        setBannerError(parseErrors.join(" "));
      }

      setRawText("");

      if (autoExecute) {
        setRunningBatch(true);
        let sawQueueVisibleOutcome = false;
        let sawKsBooked = false;
        let sawBmbHeld = false;

        try {
          for (const item of addedKimseng) {
            const st = await executeSingleKimseng(item.id, {
              manageTab: false,
              deferRefresh: true,
            });
            if (st === "booked") sawKsBooked = true;
            else sawQueueVisibleOutcome = true;
          }
          for (const item of addedBookMeBus) {
            const st = await executeSingleBookMeBus(item.id, {
              manageTab: false,
              deferRefresh: true,
              taskType: item.taskType,
            });
            if (st === "booked") sawBmbHeld = true;
            else sawQueueVisibleOutcome = true;
          }
        } finally {
          setRunningBatch(false);
        }

        if (sawQueueVisibleOutcome) {
          setRightPanelTab("queue");
        } else if (sawBmbHeld) {
          setRightPanelTab("bookmebus_live");
        } else if (sawKsBooked) {
          setRightPanelTab("kimseng_live");
        }

        if (sawKsBooked) void refreshKsTransactions(true);
        if (sawBmbHeld) void refreshBmbTransactions(true);
      } else {
        setRightPanelTab("queue");
        const parts: string[] = [];
        if (addedKimseng.length > 0) parts.push(`${addedKimseng.length} Kimseng Express`);
        if (addedBookMeBus.length > 0) parts.push(`${addedBookMeBus.length} BookMeBus`);
        setBannerInfo(`Added ${parts.join(" + ")} item(s) to queue.`);
      }
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : "Network error while parsing.");
    } finally {
      setIsSubmittingParse(false);
    }
  };

  const handleParseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await parseAndMaybeExecute(false);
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
        void parseAndMaybeExecute(true);
      }
    }
  };

  const handleSaveKimsengEdit = async (
    id: string,
    patch: {
      fromId: number | null;
      toId: number | null;
      kimsengDate: string;
      departureTime: string;
      seats: string[];
    }
  ) => {
    setBannerError(null);
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = (await res.json()) as { booking?: BookingQueueItem; error?: string };
    if (!res.ok || !data.booking) {
      setBannerError(data.error ?? "Failed to update Kimseng booking.");
      return;
    }
    setKsBookings((prev) => prev.map((b) => (b.id === id ? data.booking! : b)));
  };

  const handleSaveBookMeBusEdit = async (
    id: string,
    patch: {
      ticketId?: string;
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
    setBmbBookings((prev) => prev.map((b) => (b.id === id ? data.booking! : b)));
  };

  const handleDeleteKimseng = async (id: string) => {
    const res = await fetch(`/api/bookings/${id}`, { method: "DELETE" });
    if (res.ok) setKsBookings((prev) => prev.filter((b) => b.id !== id));
  };

  const handleDeleteBookMeBus = async (id: string) => {
    const res = await fetch(`/api/bookmebus/bookings/${id}`, { method: "DELETE" });
    if (res.ok) setBmbBookings((prev) => prev.filter((b) => b.id !== id));
  };

  const handleClearCompletedQueue = async () => {
    const [r1, r2] = await Promise.all([
      fetch("/api/bookings?scope=completed", { method: "DELETE" }),
      fetch("/api/bookmebus/bookings?scope=completed", { method: "DELETE" }),
    ]);
    let removed = 0;
    if (r1.ok) {
      const d1 = (await r1.json()) as { removed?: number; bookings: BookingQueueItem[] };
      removed += d1.removed ?? 0;
      setKsBookings(d1.bookings ?? []);
    }
    if (r2.ok) {
      const d2 = (await r2.json()) as { removed?: number; bookings: BookMeBusQueueItem[] };
      removed += d2.removed ?? 0;
      setBmbBookings(d2.bookings ?? []);
    }
    setBannerInfo(`Cleared ${removed} completed item(s) from queue.`);
  };

  const handleClearAllQueue = async () => {
    const [r1, r2] = await Promise.all([
      fetch("/api/bookings?scope=all", { method: "DELETE" }),
      fetch("/api/bookmebus/bookings?scope=all", { method: "DELETE" }),
    ]);
    let removed = 0;
    if (r1.ok) {
      const d1 = (await r1.json()) as { removed?: number; bookings: BookingQueueItem[] };
      removed += d1.removed ?? 0;
      setKsBookings(d1.bookings ?? []);
    }
    if (r2.ok) {
      const d2 = (await r2.json()) as { removed?: number; bookings: BookMeBusQueueItem[] };
      removed += d2.removed ?? 0;
      setBmbBookings(d2.bookings ?? []);
    }
    setConfirmClearQueue(false);
    setBannerInfo(`Cleared ${removed} item(s) from booking queue history.`);
  };

  const handleRunAllPending = async () => {
    if (readyToApprove.length === 0) return;
    setRunningBatch(true);
    try {
      for (const entry of readyToApprove) {
        if (entry.portal === "kimseng") {
          await executeSingleKimseng(entry.item.id, { manageTab: false });
        } else {
          await executeSingleBookMeBus(entry.item.id, { manageTab: false });
        }
      }
    } finally {
      setRunningBatch(false);
    }
  };

  // Kimseng live history controls
  const handleClearKsTx = async () => {
    setIsRefreshingTx(true);
    try {
      const latestCreatedAt = ksTx.reduce((max, tx) => Math.max(max, tx.createdAt), 0);
      const res = await fetch("/api/transactions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingIds: ksTx.map((tx) => tx.bookingId),
          latestCreatedAt,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          transactions?: LiveKimsengTransaction[];
          totalCount?: number;
          hiddenCount?: number;
        };
        setKsTx(data.transactions ?? []);
        setKsTotalTx(data.totalCount ?? 0);
        setKsHiddenTx(data.hiddenCount ?? 0);
        setKsHighlightTx(false);
        setBannerInfo("Cleared Kimseng transaction history from this dashboard.");
      }
    } finally {
      setIsRefreshingTx(false);
    }
  };

  const handleRestoreKsTx = async () => {
    setIsRefreshingTx(true);
    try {
      const res = await fetch("/api/transactions?action=restore", { method: "DELETE" });
      if (res.ok) {
        const data = (await res.json()) as {
          transactions?: LiveKimsengTransaction[];
          totalCount?: number;
          hiddenCount?: number;
        };
        setKsTx(data.transactions ?? []);
        setKsTotalTx(data.totalCount ?? 0);
        setKsHiddenTx(data.hiddenCount ?? 0);
      }
    } finally {
      setIsRefreshingTx(false);
    }
  };

  // BookMeBus live history controls
  const handleClearBmbTx = async () => {
    setIsRefreshingTx(true);
    try {
      const res = await fetch("/api/bookmebus/transactions", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reservationNos: bmbTx.map((tx) => tx.reservationNo),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          transactions?: LiveBookMeBusTransaction[];
          totalCount?: number;
          hiddenCount?: number;
        };
        setBmbTx(data.transactions ?? []);
        setBmbTotalTx(data.totalCount ?? 0);
        setBmbHiddenTx(data.hiddenCount ?? 0);
        setBmbHighlightTx(false);
        setBannerInfo("Cleared BookMeBus reservation history from this dashboard.");
      }
    } finally {
      setIsRefreshingTx(false);
    }
  };

  const handleRestoreBmbTx = async () => {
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
        setBmbTx(data.transactions ?? []);
        setBmbTotalTx(data.totalCount ?? 0);
        setBmbHiddenTx(data.hiddenCount ?? 0);
      }
    } finally {
      setIsRefreshingTx(false);
    }
  };

  // Login modal handlers
  const openKsLoginModal = () => {
    setKsModalError(null);
    if (!ksLoginEmail && ksAuth.emailHint) setKsLoginEmail(ksAuth.emailHint);
    setShowKsLoginModal(true);
  };

  const openBmbLoginModal = () => {
    setBmbModalError(null);
    if (!bmbUsername && bmbAuth.usernameHint) setBmbUsername(bmbAuth.usernameHint);
    setShowBmbLoginModal(true);
  };

  const handleKsLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setKsModalError(null);
    setBannerError(null);
    setKsConnecting(true);
    try {
      const res = await fetch("/api/auth/kimseng", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: ksLoginEmail.trim(),
          password: ksLoginPassword,
          rememberCredentials: ksRemember,
        }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        message?: string;
        status?: AuthStatusResponse;
      };
      if (data.status) setKsAuth(data.status);
      if (res.ok && data.authenticated) {
        setShowKsLoginModal(false);
        setKsLoginPassword("");
        setBannerInfo(data.message ?? "Connected to Kimseng Express.");
        await refreshKsTransactions(false);
      } else {
        setKsModalError(data.message ?? "Invalid email or password.");
      }
    } catch (error) {
      setKsModalError(error instanceof Error ? error.message : "Network error while signing in.");
    } finally {
      setKsConnecting(false);
    }
  };

  const handleKsDisconnect = async () => {
    setKsModalError(null);
    setKsConnecting(true);
    try {
      const res = await fetch("/api/auth/kimseng", { method: "DELETE" });
      const data = (await res.json()) as { status?: AuthStatusResponse };
      if (data.status) setKsAuth(data.status);
      setKsLoginPassword("");
      setKsTx([]);
      setKsTotalTx(0);
      setKsHiddenTx(0);
      setBannerInfo("Disconnected Kimseng Express session.");
    } catch (error) {
      setKsModalError(error instanceof Error ? error.message : "Failed to disconnect.");
    } finally {
      setKsConnecting(false);
    }
  };

  const handleBmbLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBmbModalError(null);
    setBannerError(null);
    setBmbConnecting(true);
    try {
      const res = await fetch("/api/bookmebus/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: bmbUsername.trim(),
          password: bmbPassword,
          rememberCredentials: bmbRemember,
        }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        message?: string;
        status?: BookMeBusAuthStatus;
      };
      if (data.status) setBmbAuth(data.status);
      if (res.ok && data.authenticated) {
        setShowBmbLoginModal(false);
        setBmbPassword("");
        setBannerInfo(data.message ?? "Connected to BookMeBus.");
        await refreshBmbTransactions(false);
      } else {
        setBmbModalError(data.message ?? "Invalid BookMeBus username or password.");
      }
    } catch (error) {
      setBmbModalError(error instanceof Error ? error.message : "Network error while signing in.");
    } finally {
      setBmbConnecting(false);
    }
  };

  const handleBmbDisconnect = async () => {
    setBmbModalError(null);
    setBmbConnecting(true);
    try {
      const res = await fetch("/api/bookmebus/auth", { method: "DELETE" });
      const data = (await res.json()) as { status?: BookMeBusAuthStatus };
      if (data.status) setBmbAuth(data.status);
      setBmbPassword("");
      setBmbTx([]);
      setBmbTotalTx(0);
      setBmbHiddenTx(0);
      setBannerInfo("Disconnected BookMeBus session.");
    } catch (error) {
      setBmbModalError(error instanceof Error ? error.message : "Failed to disconnect.");
    } finally {
      setBmbConnecting(false);
    }
  };

  const handlePruneDb = async () => {
    setBannerError(null);
    setBannerInfo(null);
    setIsPruningDb(true);
    try {
      const res = await fetch("/api/db/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        result?: PruneDatabaseResult;
        stats?: DatabaseStorageStats;
      };
      const nextStats = data.stats ?? data.result?.stats ?? undefined;
      if (nextStats) setDbStats(nextStats);
      await reloadQueues();

      const deletedTotal =
        (data.result?.deletedKimseng ?? 0) + (data.result?.deletedBookMeBus ?? 0);
      const mb = nextStats ? (nextStats.usedBytes / (1024 * 1024)).toFixed(1) : "?";
      setBannerInfo(
        deletedTotal > 0
          ? `Pruned ${deletedTotal} old finished booking(s). Neon DB: ${mb} MB / 500 MB.`
          : `Neon DB is already clean (${mb} MB / 500 MB).`
      );
    } catch (error) {
      setBannerError(
        error instanceof Error ? error.message : "Failed to prune Neon database."
      );
    } finally {
      setIsPruningDb(false);
    }
  };

  const openBoardingFromRow = useCallback(
    (trip: string, depart: string) => {
      const url = buildBoardingUrlFromLiveRow(trip, depart);
      const query = url.includes("?") ? url.split("?")[1] : "";
      const params = new URLSearchParams(query);

      const parts = trip
        .split(/\s*(?:→|->|—|–|-|\bto\b)\s*/i)
        .map((p) => p.trim())
        .filter(Boolean);
      const parsedOrigin = Number(params.get("origin")) || (parts[0] ? resolveBookMeBusLocationId(parts[0]) : null) || 1;
      const parsedDest = Number(params.get("destination")) || (parts[1] ? resolveBookMeBusLocationId(parts[1]) : null) || 6;
      const parsedDate = params.get("date") || initialTodayDates.bookmebusDate;
      const dmy = parsedDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      const parsedIso = dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : initialTodayDates.isoDate;
      const rawTime = params.get("time") || "";
      const parsedTime = rawTime ? normalizeDepartureTime(rawTime) : "";

      setBoardingNav((prev) => ({
        originId: parsedOrigin,
        destinationId: parsedDest,
        bookmebusDate: parsedDate,
        isoDate: parsedIso,
        timeHint: parsedTime,
        keyNonce: prev.keyNonce + 1,
      }));
      setActiveTopView("boarding");
    },
    [initialTodayDates.bookmebusDate, initialTodayDates.isoDate]
  );

  const executeButtonClass = dryRun
    ? "bg-teal-600 hover:bg-teal-700"
    : detectedSummary.kimsengChunks.length === 0 && detectedSummary.bookmebusChunks.length > 0
      ? "bg-amber-600 hover:bg-amber-700"
      : "bg-blue-600 hover:bg-blue-700";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Unified Header */}
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white dark:bg-blue-600">
                KS
              </span>
              <h1 className="text-base font-bold tracking-tight sm:text-lg">KS AI</h1>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                Auto-Detect Booking Workspace
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Single input automatically detects Telegram, BookMeBus Reservation, or
              12go/SIMA/Memotechs tickets and routes execution.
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

            {/* Kimseng Auth Pill + Action */}
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  ksAuth.hasSavedSession || ksAuth.hasEnvCredentials
                    ? "bg-emerald-500"
                    : "bg-amber-500"
                )}
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Kimseng:{" "}
                <span className="font-semibold">
                  {ksAuth.hasSavedSession
                    ? ksAuth.emailHint || "Connected"
                    : ksAuth.hasSavedCredentials || ksAuth.hasEnvCredentials
                      ? "Auto"
                      : "Offline"}
                </span>
              </span>
              <button
                type="button"
                disabled={isAnyAutomationBusy}
                onClick={openKsLoginModal}
                className="ml-1 rounded bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
              >
                {ksAuth.hasSavedSession ? "Switch" : "Login"}
              </button>
            </div>

            {/* BookMeBus Auth Pill + Action */}
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800">
              <span
                className={cn(
                  "h-2 w-2 rounded-full",
                  bmbAuth.hasSavedSession || bmbAuth.hasEnvCredentials
                    ? "bg-emerald-500"
                    : "bg-amber-500"
                )}
              />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                BookMeBus:{" "}
                <span className="font-semibold">
                  {bmbAuth.hasSavedSession
                    ? bmbAuth.usernameHint || "Connected"
                    : bmbAuth.hasSavedCredentials || bmbAuth.hasEnvCredentials
                      ? "Auto"
                      : "Offline"}
                </span>
              </span>
              <button
                type="button"
                disabled={isAnyAutomationBusy}
                onClick={openBmbLoginModal}
                className="ml-1 rounded bg-amber-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {bmbAuth.hasSavedSession ? "Switch" : "Login"}
              </button>
            </div>

            {/* Print Extension Installer Button */}
            <button
              type="button"
              onClick={() => setShowExtensionModal(true)}
              title="Save unpacked 80mm Driver Print Chrome/Edge extension folder or ZIP"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-950/80"
            >
              Print Extension
            </button>

            {/* Live Boarding List Toggle Button */}
            <button
              type="button"
              onClick={() =>
                setActiveTopView((prev) => (prev === "boarding" ? "booking" : "boarding"))
              }
              title="Toggle live passenger boarding list"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition",
                activeTopView === "boarding"
                  ? "border-emerald-600 bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
                  : "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950/90"
              )}
            >
              {activeTopView === "boarding" ? "✓ Boarding List" : "Boarding List"}
            </button>

            {/* Lobby Boarding Voice Announcer Toggle Button */}
            <button
              type="button"
              onClick={() =>
                setActiveTopView((prev) => (prev === "voice" ? "booking" : "voice"))
              }
              title="Open Khmer + English lobby boarding voice announcer"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition",
                activeTopView === "voice"
                  ? "border-sky-600 bg-sky-600 text-white shadow-sm hover:bg-sky-700"
                  : "border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300 dark:hover:bg-sky-950/90"
              )}
            >
              {activeTopView === "voice" ? "✓ 🔊 Lobby Voice" : "🔊 Lobby Voice"}
            </button>

            {/* Neon DB Storage Meter + Manual Prune */}
            {dbStats?.configured && (
              <div
                title={`Kimseng rows: ${dbStats.kimsengRows} | BookMeBus rows: ${dbStats.bookmebusRows} | Auto-prune: 14d / 200 rows (emergency guard at 75%)`}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800"
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    dbStats.usagePercent >= 75
                      ? "bg-rose-500"
                      : dbStats.usagePercent >= 60
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                  )}
                />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Neon DB:{" "}
                  <span className="font-mono font-semibold">
                    {(dbStats.usedBytes / (1024 * 1024)).toFixed(1)} MB
                  </span>
                  <span className="text-slate-400"> / 500 MB</span>
                </span>
                <button
                  type="button"
                  disabled={isPruningDb || isAnyAutomationBusy}
                  onClick={() => void handlePruneDb()}
                  className="ml-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {isPruningDb ? "Pruning..." : "Prune"}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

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

        {activeTopView === "boarding" ? (
          <BoardingWorkspace
            key={boardingNav.keyNonce}
            embedded
            onCloseEmbedded={() => setActiveTopView("booking")}
            onExternalOpenLogin={openBmbLoginModal}
            onOpenVoiceAnnounce={({ originId, destinationId, departureTime, plateNumber }) => {
              setVoiceNav((prev) => ({
                originName: getBookMeBusLocationName(originId),
                destinationName: getBookMeBusLocationName(destinationId),
                departureTime: departureTime || "09:00 AM",
                plateNumber: plateNumber || "2AK 57-01",
                keyNonce: prev.keyNonce + 1,
              }));
              setActiveTopView("voice");
            }}
            initialGrid={null}
            initialAnnotations={null}
            initialAuthStatus={bmbAuth}
            initialOriginId={boardingNav.originId}
            initialDestinationId={boardingNav.destinationId}
            initialBookmebusDate={boardingNav.bookmebusDate}
            initialIsoDate={boardingNav.isoDate}
            initialTimeHint={boardingNav.timeHint}
            initialDemoMode={
              !(
                bmbAuth.hasSavedSession ||
                bmbAuth.hasSavedCredentials ||
                bmbAuth.hasEnvCredentials
              )
            }
          />
        ) : activeTopView === "voice" ? (
          <VoiceAnnounceWorkspace
            key={voiceNav.keyNonce}
            embedded
            onCloseEmbedded={() => setActiveTopView("booking")}
            bmbAuthStatus={bmbAuth}
            initialTodayDates={initialTodayDates}
            initialOriginName={voiceNav.originName}
            initialDestinationName={voiceNav.destinationName}
            initialDepartureTime={voiceNav.departureTime}
            initialPlateNumber={voiceNav.plateNumber}
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
          {/* Left Column: Unified Auto-Detect Input Box */}
          <section className="md:col-span-5">
            <form
              onSubmit={handleParseSubmit}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Input Booking Information
                </h2>
                <span
                  className={cn(
                    "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                    detectionBadge.className
                  )}
                >
                  {detectionBadge.text}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Paste any booking text (Telegram, Reservation Detail, 12go/SIMA/Memotechs Ticket, or
                redBus Phone Update). Automatically routes to Kimseng Express or BookMeBus.
              </p>

              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
                rows={16}
                placeholder="Paste Telegram booking, Reservation No..., 12go/SIMA/Memotechs Ticket, or redBus booking text here..."
                className="mt-3 w-full rounded-xl border border-slate-300 bg-slate-50 p-3 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600"
              />
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Press{" "}
                <kbd className="rounded border border-slate-300 px-1 py-0.5 font-mono text-[10px] dark:border-slate-700">
                  Enter
                </kbd>{" "}
                to Execute Task &middot;{" "}
                <kbd className="rounded border border-slate-300 px-1 py-0.5 font-mono text-[10px] dark:border-slate-700">
                  Ctrl+Enter
                </kbd>{" "}
                for a new line
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSubmittingParse || isAnyAutomationBusy || !rawText.trim()}
                  onClick={() => void parseAndMaybeExecute(true)}
                  className={cn(
                    "flex-1 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50",
                    executeButtonClass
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

          {/* Right Column: Unified Live Activity & Queue */}
          <section className="md:col-span-7">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900">
              {/* Top Panel Mode Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("kimseng_live")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                      rightPanelTab === "kimseng_live"
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    )}
                  >
                    Kimseng Live ({ksTx.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightPanelTab("bookmebus_live")}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                      rightPanelTab === "bookmebus_live"
                        ? "bg-amber-600 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    )}
                  >
                    BookMeBus Live ({bmbTx.length})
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
                    Booking Queue ({queueCounts.all})
                    {queueCounts.issues > 0 && (
                      <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {queueCounts.issues}
                      </span>
                    )}
                  </button>
                </div>

                {/* Right-side Toolbar Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  {rightPanelTab === "kimseng_live" && (
                    <>
                      {ksTx.length > 0 && (
                        <button
                          type="button"
                          disabled={isRefreshingTx}
                          onClick={() => void handleClearKsTx()}
                          className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          Clear History
                        </button>
                      )}
                      {ksHiddenTx > 0 && (
                        <button
                          type="button"
                          disabled={isRefreshingTx}
                          onClick={() => void handleRestoreKsTx()}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Restore All ({ksTotalTx})
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isRefreshingTx}
                        onClick={() => void refreshKsTransactions(false)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {isRefreshingTx ? "Refreshing..." : "↻ Refresh"}
                      </button>
                      <a
                        href={`${KIMSENG_BASE_URL}/ticket-and-schedule/ticket-history`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:text-blue-400 dark:hover:bg-slate-800"
                      >
                        Kimseng History ↗
                      </a>
                    </>
                  )}

                  {rightPanelTab === "bookmebus_live" && (
                    <>
                      {bmbTx.length > 0 && (
                        <button
                          type="button"
                          disabled={isRefreshingTx}
                          onClick={() => void handleClearBmbTx()}
                          className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          Clear History
                        </button>
                      )}
                      {bmbHiddenTx > 0 && (
                        <button
                          type="button"
                          disabled={isRefreshingTx}
                          onClick={() => void handleRestoreBmbTx()}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          Restore All ({bmbTotalTx})
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isRefreshingTx}
                        onClick={() => void refreshBmbTransactions(false)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        {isRefreshingTx ? "Refreshing..." : "↻ Refresh"}
                      </button>
                      <a
                        href={`${BOOKMEBUS_BASE_URL}/en/admin/reservations`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-amber-600 hover:bg-amber-50 dark:border-slate-700 dark:text-amber-400 dark:hover:bg-slate-800"
                      >
                        BookMeBus Admin ↗
                      </a>
                    </>
                  )}
                </div>
              </div>

              {rightPanelTab === "kimseng_live" && (
                <div className="mt-4">
                  <TransactionList
                    transactions={ksTx}
                    totalCount={ksTotalTx}
                    hiddenCount={ksHiddenTx}
                    errorMessage={ksTxError}
                    isRefreshing={isRefreshingTx}
                    highlightNewest={ksHighlightTx}
                    isConnected={ksAuth.hasSavedSession || ksAuth.hasSavedCredentials}
                    onOpenLogin={openKsLoginModal}
                    onRestoreAll={() => void handleRestoreKsTx()}
                  />
                </div>
              )}

              {rightPanelTab === "bookmebus_live" && (
                <div className="mt-4">
                  <BookMeBusTransactionList
                    transactions={bmbTx}
                    totalCount={bmbTotalTx}
                    hiddenCount={bmbHiddenTx}
                    errorMessage={bmbTxError}
                    isRefreshing={isRefreshingTx}
                    highlightNewest={bmbHighlightTx}
                    isConnected={bmbAuth.hasSavedSession || bmbAuth.hasSavedCredentials}
                    onOpenLogin={openBmbLoginModal}
                    onRestoreAll={() => void handleRestoreBmbTx()}
                    onOpenBoardingFromRow={openBoardingFromRow}
                  />
                </div>
              )}

              {rightPanelTab === "queue" && (
                <div className="mt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ["all", `All (${queueCounts.all})`],
                          ["queued", `Pending (${queueCounts.queued})`],
                          ["issues", `Issues (${queueCounts.issues})`],
                          ["booked", `Booked (${queueCounts.booked})`],
                        ] as const
                      ).map(([tabKey, label]) => (
                        <button
                          key={tabKey}
                          type="button"
                          onClick={() => setQueueFilter(tabKey)}
                          className={cn(
                            "rounded-lg px-2.5 py-1 text-xs font-semibold transition",
                            queueFilter === tabKey
                              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {queueCounts.booked > 0 && !confirmClearQueue && (
                        <button
                          type="button"
                          disabled={isAnyAutomationBusy}
                          onClick={() => void handleClearCompletedQueue()}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Clear Booked
                        </button>
                      )}

                      {queueCounts.all > 0 &&
                        (confirmClearQueue ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isAnyAutomationBusy}
                              onClick={() => void handleClearAllQueue()}
                              className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                            >
                              Confirm Clear All ({queueCounts.all})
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
                        onClick={() => void handleRunAllPending()}
                        className={cn(
                          "rounded-lg px-3 py-1 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50",
                          dryRun
                            ? "bg-teal-600 hover:bg-teal-700"
                            : "bg-emerald-600 hover:bg-emerald-700"
                        )}
                      >
                        {runningBatch
                          ? "Running Queue..."
                          : dryRun
                            ? `Dry Run All (${readyToApprove.length})`
                            : `Execute All (${readyToApprove.length})`}
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 space-y-3">
                    {filteredQueue.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        No items in queue. Paste any booking text on the left and press Enter to
                        auto-detect and run.
                      </div>
                    ) : (
                      filteredQueue.map((entry) =>
                        entry.portal === "kimseng" ? (
                          <div key={`ks-${entry.item.id}`} className="space-y-1">
                            <div className="flex items-center gap-1.5 px-1">
                              <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-700 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300">
                                Kimseng Express
                              </span>
                            </div>
                            <BookingCard
                              booking={entry.item}
                              dryRun={dryRun}
                              isBusy={isAnyAutomationBusy}
                              onExecute={async (id) => {
                                await executeSingleKimseng(id);
                              }}
                              onSaveEdit={handleSaveKimsengEdit}
                              onDelete={handleDeleteKimseng}
                            />
                          </div>
                        ) : (
                          <div key={`bmb-${entry.item.id}`} className="space-y-1">
                            <div className="flex items-center gap-1.5 px-1">
                              <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                                BookMeBus
                              </span>
                            </div>
                            <BookMeBusCard
                              booking={entry.item}
                              dryRun={dryRun}
                              isBusy={isAnyAutomationBusy}
                              onExecute={async (id) => {
                                await executeSingleBookMeBus(id);
                              }}
                              onSaveEdit={handleSaveBookMeBusEdit}
                              onDelete={handleDeleteBookMeBus}
                            />
                          </div>
                        )
                      )
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
          </div>
        )}
      </main>

      {/* Kimseng Express Login Modal */}
      {showKsLoginModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="kimseng-login-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="kimseng-login-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  Connect Kimseng Express
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Sign in with your <span className="font-mono">admin.kimsengexpress.com</span>{" "}
                  account. Your login session is bound to this browser/device only and will not
                  affect other users.
                </p>
              </div>
              <button
                type="button"
                disabled={ksConnecting}
                onClick={() => setShowKsLoginModal(false)}
                className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            {ksModalError && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                {ksModalError}
              </div>
            )}

            <form onSubmit={handleKsLoginSubmit} className="mt-4 space-y-3">
              <label className="block text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Email Address
                </span>
                <input
                  type="email"
                  required
                  autoFocus
                  value={ksLoginEmail}
                  onChange={(e) => setKsLoginEmail(e.target.value)}
                  placeholder="Enter Kimseng Email Address"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Password
                </span>
                <input
                  type="password"
                  required
                  value={ksLoginPassword}
                  onChange={(e) => setKsLoginPassword(e.target.value)}
                  placeholder="Enter Password"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={ksRemember}
                  onChange={(e) => setKsRemember(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-blue-600"
                />
                Keep me signed in (auto-reconnect if session expires)
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {ksAuth.hasSavedSession ? (
                  <button
                    type="button"
                    disabled={ksConnecting}
                    onClick={() => void handleKsDisconnect()}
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
                    disabled={ksConnecting}
                    onClick={() => setShowKsLoginModal(false)}
                    className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={ksConnecting}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {ksConnecting ? "Signing in..." : "Sign In to Kimseng"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BookMeBus Login Modal */}
      {showBmbLoginModal && (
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
                  Connect BookMeBus
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Sign in with your{" "}
                  <span className="font-mono">kimsengexpress.bookmebus.com</span> account. Your
                  login session is bound to this browser/device only and will not affect other
                  users.
                </p>
              </div>
              <button
                type="button"
                disabled={bmbConnecting}
                onClick={() => setShowBmbLoginModal(false)}
                className="rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            {bmbModalError && (
              <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                {bmbModalError}
              </div>
            )}

            <form onSubmit={handleBmbLoginSubmit} className="mt-4 space-y-3">
              <label className="block text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Username</span>
                <input
                  type="text"
                  required
                  autoFocus
                  value={bmbUsername}
                  onChange={(e) => setBmbUsername(e.target.value)}
                  placeholder="Enter BookMeBus Username"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="block text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Password</span>
                <input
                  type="password"
                  required
                  value={bmbPassword}
                  onChange={(e) => setBmbPassword(e.target.value)}
                  placeholder="Enter Password"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={bmbRemember}
                  onChange={(e) => setBmbRemember(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-amber-600"
                />
                Keep me signed in (auto-reconnect if session expires)
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                {bmbAuth.hasSavedSession ? (
                  <button
                    type="button"
                    disabled={bmbConnecting}
                    onClick={() => void handleBmbDisconnect()}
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
                    disabled={bmbConnecting}
                    onClick={() => setShowBmbLoginModal(false)}
                    className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={bmbConnecting}
                    className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {bmbConnecting ? "Signing in..." : "Sign In to BookMeBus"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <ExtensionDownloadModal
        open={showExtensionModal}
        onClose={() => setShowExtensionModal(false)}
      />
    </div>
  );
}
