'use client';

import { MessageSquare } from 'lucide-react';
import { useThread, useThreads } from '@/lib/queries/messages';
import { cn } from '@/lib/utils';
import { Conversation } from './conversation';
import { ThreadList } from './thread-list';

/** Owner: Messages module. Inbox (B3): list or thread on phones, three columns when wide. */
export function InboxView({ threadId }: { threadId?: string }) {
  const threads = useThreads();
  const active = useThread(threadId ?? '', { enabled: !!threadId });
  const list = threads.data ?? [];
  // Empty threads aren't listed; show the open one anyway.
  const withActive = threadId && active.data && !list.some((t) => t.id === threadId) ? [active.data, ...list] : list;

  return (
    <main className="flex min-h-0 flex-1">
      <ThreadList
        threads={withActive}
        loading={threads.isLoading}
        error={threads.isError && !threads.data}
        onRetry={() => void threads.refetch()}
        activeId={threadId}
        className={cn('w-full lg:w-[360px] lg:flex-none', threadId && 'hidden lg:flex')}
      />
      {threadId ? (
        <Conversation threadId={threadId} />
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-2 bg-canvas text-center text-muted lg:flex">
          <MessageSquare aria-hidden className="size-8" />
          <p className="m-0">Pick a conversation to read it.</p>
        </div>
      )}
    </main>
  );
}
