'use client';

import type { AdminSummaryDto } from '@hongwang/shared';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Logo } from '@/components/layout/logo';
import { Skeleton } from '@/components/ui/feedback';
import { useSession } from '@/lib/auth/session';
import { useAdminSummary } from '@/lib/queries/admin';
import { cn } from '@/lib/utils';

const SECTIONS = [
  { href: '/admin/identity', label: 'Identity checks', count: (s: AdminSummaryDto) => s.identityChecks },
  { href: '/admin/listings', label: 'Listing reviews', count: (s: AdminSummaryDto) => s.listingsInReview },
  { href: '/admin/reports', label: 'Reports', count: (s: AdminSummaryDto) => s.openReports },
  { href: '/admin/disputes', label: 'Disputes', count: (s: AdminSummaryDto) => s.openDisputes },
  { href: '/admin/payouts', label: 'Payouts', count: (s: AdminSummaryDto) => s.payoutsToSend + s.payoutAccountsToCheck },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/audit', label: 'Audit log' },
  { href: '/admin/queues', label: 'Queues', newTab: true },
] as const;

/** Owner: Admin module. Console frame (design D1): header, sections with counts, staff-only gate. */
export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useSession();
  const pathname = usePathname();
  const isAdmin = user?.role === 'admin';
  const summary = useAdminSummary(isAdmin);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-line bg-surface px-4 py-3 sm:px-8">
        <div className="flex items-center gap-2.5">
          <Logo href="/admin" />
          <span className="rounded-small bg-info-ink px-2 py-0.5 text-xs font-semibold text-white">Admin</span>
        </div>
        {user && (
          <div className="flex items-center gap-3 text-sm text-ink-2">
            <span>{user.firstName} · Trust and safety</span>
            <Link href="/" className="inline-flex min-h-11 items-center font-medium">
              Leave admin
            </Link>
          </div>
        )}
      </header>
      {isLoading ? (
        <div className="p-8" aria-busy>
          <Skeleton className="h-40" />
        </div>
      ) : !isAdmin ? (
        <main className="mx-auto max-w-lg p-10 text-center">
          <h1 className="m-0 font-display text-2xl font-medium">This area is for Hongwang staff</h1>
          <p className="text-muted">Your account can’t open the admin console.</p>
          <Link href="/">Back to Hongwang</Link>
        </main>
      ) : (
        <div className="flex flex-1 flex-col md:flex-row">
          <nav
            aria-label="Admin sections"
            className="relative flex gap-1 overflow-x-auto border-b border-line bg-surface p-3 md:w-[240px] md:flex-none md:flex-col md:border-r md:border-b-0 md:px-3 md:py-5"
          >
            {SECTIONS.map((s) => {
              const active = pathname.startsWith(s.href);
              const count = 'count' in s && summary.data ? s.count(summary.data) : undefined;
              return (
                <Link
                  key={s.href}
                  href={s.href}
                  {...('newTab' in s ? { target: '_blank', rel: 'noopener' } : {})}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-11 flex-none items-center justify-between gap-2 rounded-field px-3 text-ink no-underline hover:bg-subtle hover:text-ink',
                    active ? 'bg-subtle font-semibold' : 'font-medium',
                  )}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {s.label}
                    {'newTab' in s && (
                      <>
                        <ExternalLink aria-hidden className="size-3.5 text-muted" />
                        <span className="sr-only"> (opens in a new tab)</span>
                      </>
                    )}
                  </span>
                  {!!count && (
                    <span className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-info-ink px-1.5 text-xs font-semibold text-white">
                      {count}
                      <span className="sr-only"> waiting</span>
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
          <main className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-7 pb-12 sm:px-8">{children}</main>
        </div>
      )}
    </div>
  );
}

/** ✓ / ! / ✕ check line (design D1). */
export function CheckList({ checks }: { checks: { tone: 'ok' | 'warn' | 'bad'; label: string }[] }) {
  const mark = { ok: ['✓', 'bg-brand-soft text-brand-ink'], warn: ['!', 'bg-warn-bg text-warn-ink'], bad: ['✕', 'bg-danger-bg text-danger-ink'] } as const;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {checks.map((c) => (
        <li key={c.label} className="flex items-center gap-2.5">
          <span aria-hidden className={cn('inline-flex size-[22px] flex-none items-center justify-center rounded-full text-xs font-bold', mark[c.tone][1])}>
            {mark[c.tone][0]}
          </span>
          <span>
            <span className="sr-only">{c.tone === 'ok' ? 'Passed: ' : c.tone === 'warn' ? 'Check: ' : 'Problem: '}</span>
            {c.label}
          </span>
        </li>
      ))}
    </ul>
  );
}
