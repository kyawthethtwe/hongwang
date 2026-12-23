'use client';

import type { ThreadDto } from '@hongwang/shared';
import { MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/feedback';
import { Avatar } from '@/components/ui/surfaces';
import { cn } from '@/lib/utils';
import { listTime, threadContext } from './inbox-format';

/** Left column (B3): search and conversations. */
export function ThreadList({
  threads,
  loading,
  error,
  onRetry,
  activeId,
  className,
}: {
  threads: ThreadDto[];
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  activeId?: string;
  className?: string;
}) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return threads;
    return threads.filter((t) =>
      [t.other.displayName, t.listing.title, t.lastMessage?.body ?? ''].some((s) => s.toLowerCase().includes(needle)),
    );
  }, [threads, q]);

  return (
    <section aria-label="Conversations" className={cn('flex min-h-0 flex-col border-line lg:border-r', className)}>
      <div className="px-5 pt-5 pb-3">
        <h1 className="m-0 mb-3 font-display text-[28px] font-medium tracking-[-0.01em]">Inbox</h1>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2">
          Search messages
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} className="font-normal" />
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {loading ? (
          <div className="flex flex-col gap-2 p-2" aria-busy>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[76px] rounded-button" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="flex flex-col items-start gap-2 p-3 text-sm">
            <p className="m-0">We couldn’t load your messages.</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : threads.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <MessageSquare aria-hidden className="size-7 text-muted" />
            <p className="m-0 font-semibold">No messages yet</p>
            <p className="m-0 text-sm text-muted">Message a host from a listing, and the conversation shows up here.</p>
            <Link href="/" className="mt-1 text-sm font-semibold">
              Explore rooms
            </Link>
          </div>
        ) : shown.length === 0 ? (
          <p className="m-0 p-4 text-sm text-muted">No conversations match “{q.trim()}”.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {shown.map((t) => (
              <li key={t.id}>
                <ThreadRow thread={t} active={t.id === activeId} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function ThreadRow({ thread: t, active }: { thread: ThreadDto; active: boolean }) {
  const unread = t.unreadCount > 0;
  const preview = t.lastMessage ? `${t.lastMessage.mine ? 'You: ' : ''}${t.lastMessage.body}` : 'No messages yet';
  return (
    <Link
      href={`/inbox/${t.id}`}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex w-full items-start gap-3 rounded-button p-3 text-ink no-underline hover:bg-canvas hover:text-ink',
        active && 'bg-subtle hover:bg-subtle',
      )}
    >
      <Avatar name={t.other.displayName} initials={t.other.initials} src={t.other.avatarUrl} size={44} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex justify-between gap-2">
          <span className={cn('truncate', unread ? 'font-bold' : 'font-semibold')}>{t.other.displayName}</span>
          {t.lastMessage && <span className="text-xs whitespace-nowrap text-muted">{listTime(t.lastMessage.createdAt)}</span>}
        </span>
        <span className="truncate text-[13px] text-ink-2">{threadContext(t)}</span>
        <span className="flex items-center gap-2">
          <span className={cn('min-w-0 flex-1 truncate text-sm', unread ? 'font-semibold text-ink' : 'text-muted')}>{preview}</span>
          {unread && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand px-1.5 text-xs font-semibold text-white">
              {t.unreadCount}
              <span className="sr-only"> unread</span>
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
