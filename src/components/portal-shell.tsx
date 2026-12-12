import type { AuthStatusResponse } from "@/components/booking-dashboard";
import { UnifiedDashboard } from "@/components/unified-dashboard";
import type { DatabaseStorageStats } from "@/lib/db";
import type { BookingQueueItem, LiveKimsengTransaction } from "@/types/booking";
import type {
  BookMeBusAuthStatus,
  BookMeBusQueueItem,
  LiveBookMeBusTransaction,
} from "@/types/bookmebus";

interface PortalShellProps {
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

export function PortalShell({
  kimsengProps,
  bookMeBusProps,
  initialDbStats,
  initialTodayDates,
}: PortalShellProps) {
  return (
    <UnifiedDashboard
      kimsengProps={kimsengProps}
      bookMeBusProps={bookMeBusProps}
      initialDbStats={initialDbStats}
      initialTodayDates={initialTodayDates}
    />
  );
}
