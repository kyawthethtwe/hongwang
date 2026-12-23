'use client';

import Link from 'next/link';
import { useSession } from '@/lib/auth/session';
import { useHostDashboard } from '@/lib/queries/host';
import { useUnreadCount } from '@/lib/queries/messages';
import { Logo } from './logo';
import { NavLink } from './nav-link';
import { UserMenu } from './user-menu';

/**
 * Host header (design C2-C7): logo + "Hosting", Today / Calendar / Listings / Earnings.
 * "Today" carries the number of requests waiting (from GET /host/dashboard, shared with the page).
 */
export function HostHeader({ pendingCount }: { pendingCount?: number }) {
  const { user } = useSession();
  const dashboard = useHostDashboard({ enabled: !!user && pendingCount === undefined });
  const waiting = pendingCount ?? dashboard.data?.pendingRequests.length;
  const unread = useUnreadCount(!!user).data?.threads;
  return (
    <header className="flex flex-wrap items-center gap-x-7 gap-y-1.5 border-b border-line bg-surface px-4 py-3 sm:px-10">
      <Logo href="/host" hosting />
      {/* One row that scrolls sideways under the logo until there is room beside it. */}
      <nav
        aria-label="Hosting"
        className="relative order-last -mx-4 flex w-[calc(100%+32px)] gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-0 sm:w-full sm:px-0 lg:order-none lg:w-auto"
      >
        <NavLink href="/host" exact badge={waiting}>
          Today
        </NavLink>
        <NavLink href="/host/calendar">Calendar</NavLink>
        <NavLink href="/host/listings">Listings</NavLink>
        <NavLink href="/host/earnings">Earnings</NavLink>
        <NavLink href="/inbox" badge={unread} badgeLabel="unread">
          Inbox
        </NavLink>
      </nav>
      <div className="ml-auto flex items-center gap-2.5">
        <Link
          href="/"
          className="hidden min-h-11 items-center rounded-field px-3.5 font-medium text-ink no-underline hover:bg-subtle hover:text-ink sm:inline-flex"
        >
          Switch to travelling
        </Link>
        <UserMenu mode="host" />
      </div>
    </header>
  );
}
