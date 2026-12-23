'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/** Header nav item; `exact` for index routes like /host. `badgeLabel` follows the count for screen readers ("3 unread"). */
export function NavLink({
  href,
  exact,
  children,
  badge,
  badgeLabel,
  current,
}: {
  href: string;
  exact?: boolean;
  children: React.ReactNode;
  badge?: number;
  badgeLabel?: string;
  /** Says whether this is the page you are on, when the path alone can't. */
  current?: boolean;
}) {
  const pathname = usePathname();
  const active = current ?? (pathname === href || (!exact && pathname.startsWith(`${href}/`)));
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-field px-3 font-medium no-underline transition-colors sm:px-3.5',
        active ? 'bg-subtle font-semibold text-ink hover:text-ink' : 'text-ink-2 hover:bg-subtle hover:text-ink',
      )}
    >
      {children}
      {!!badge && (
        <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold text-white">
          {badge}
          {badgeLabel && <span className="sr-only"> {badgeLabel}</span>}
        </span>
      )}
    </Link>
  );
}
