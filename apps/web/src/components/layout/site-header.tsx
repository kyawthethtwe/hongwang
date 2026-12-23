'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useSession } from '@/lib/auth/session';
import { useUnreadCount } from '@/lib/queries/messages';
import { Logo } from './logo';
import { NavLink } from './nav-link';
import { cn } from '@/lib/utils';
import { UserMenu } from './user-menu';

/**
 * Guest header (design A1, B1-B6). `center` slot for the compact search summary on listing pages.
 */
export function SiteHeader({ center }: { center?: React.ReactNode }) {
  const { user } = useSession();
  const unread = useUnreadCount(!!user).data?.threads;
  const home = usePathname() === '/';
  return (
    <header
      className={cn(
        'flex flex-wrap items-center justify-between gap-4 border-b px-4 py-3.5 sm:px-10',
        home ? 'border-sky bg-sky' : 'border-line bg-surface',
      )}
    >
      <div className="flex flex-wrap items-center gap-7">
        <Logo />
        {!user && (
          <nav aria-label="Main" className="hidden flex-wrap gap-1 md:flex">
            <Suspense>
              <SearchLinks />
            </Suspense>
          </nav>
        )}
        {user && (
          <nav aria-label="Main" className="hidden flex-wrap gap-1 md:flex">
            <NavLink href="/search">Explore</NavLink>
            <NavLink href="/trips">Trips</NavLink>
            <NavLink href="/saved">Saved</NavLink>
            <NavLink href="/inbox" badge={unread} badgeLabel="unread">
              Inbox
            </NavLink>
          </nav>
        )}
      </div>
      {center}
      <nav aria-label="Account" className="flex flex-wrap items-center gap-1.5">
        <Link
          href="/host"
          className="hidden min-h-11 items-center rounded-field px-3.5 font-medium text-ink no-underline hover:bg-subtle hover:text-ink sm:inline-flex"
        >
          Switch to hosting
        </Link>
        <UserMenu mode="guest" />
      </nav>
    </header>
  );
}

/** Both go to /search, so the `stay` in the address says which one you are on. */
function SearchLinks() {
  const onSearch = usePathname() === '/search';
  const monthly = useSearchParams().get('stay') === 'monthly';
  return (
    <>
      <NavLink href="/search" current={onSearch && !monthly}>
        Rooms
      </NavLink>
      <NavLink href="/search?stay=monthly" current={onSearch && monthly}>
        Monthly stays
      </NavLink>
    </>
  );
}

const FOOTER_LINKS = [
  ['/search', 'Rooms'],
  ['/search?stay=monthly', 'Monthly stays'],
  ['/host', 'Host a room'],
  ['/help', 'Help'],
  ['/terms', 'Terms'],
  ['/privacy', 'Privacy'],
] as const;

export function SiteFooter() {
  return (
    <footer className="flex flex-wrap items-center justify-between gap-x-10 gap-y-3 border-t border-line bg-canvas px-4 pt-6 pb-8 sm:px-10">
      <Logo />
      <nav aria-label="Footer" className="flex flex-wrap gap-x-6">
        {FOOTER_LINKS.map(([href, label]) => (
          <Link key={href} href={href} className="inline-flex min-h-11 items-center font-medium text-ink no-underline hover:text-brand hover:underline">
            {label}
          </Link>
        ))}
      </nav>
      <p className="m-0 w-full text-sm text-muted">
        This is a demo site: the rooms, hosts and reviews are made up, and no real money changes hands. Prices are in Thai baht,
        before cleaning and service fees.
      </p>
    </footer>
  );
}
