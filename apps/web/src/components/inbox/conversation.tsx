'use client';

import { MESSAGE_MAX_LENGTH, type MessageDto, type ThreadDto } from '@hongwang/shared';
import { format, parseISO } from 'date-fns';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/field';
import { Banner, Skeleton } from '@/components/ui/feedback';
import { Dialog, DialogFooter } from '@/components/ui/overlays';
import { ApiError, errorMessage } from '@/lib/api/client';
import { useTabVisible } from '@/lib/live/inbox-live';
import { useMarkRead, useMessages, useReportThread, useSendMessage, useThread } from '@/lib/queries/messages';
import { cn } from '@/lib/utils';
import { BookingCard } from './booking-card';
import { maskHint, messageTime, threadContext } from './inbox-format';

type Item = { kind: 'message'; m: MessageDto } | { kind: 'system'; id: string; text: string };

/** Oldest first, with the "Booking confirmed" line in place. */
function timeline(messages: MessageDto[], thread: ThreadDto, complete: boolean): Item[] {
  const items: Item[] = messages.map((m) => ({ kind: 'message', m }));
  const at = thread.booking?.confirmedAt;
  if (at && (complete || (messages[0] && messages[0].createdAt <= at))) {
    const system: Item = {
      kind: 'system',
      id: `confirmed-${at}`,
      text: `Booking confirmed on ${format(parseISO(at), 'EEE, MMM d')}. Phone numbers and LINE IDs can now be shared.`,
    };
    const i = items.findIndex((x) => x.kind === 'message' && x.m.createdAt > at);
    items.splice(i === -1 ? items.length : i, 0, system);
  }
  return items;
}

/** Middle and right columns (design B3) for one thread. */
export function Conversation({ threadId, className }: { threadId: string; className?: string }) {
  const thread = useThread(threadId);
  const messages = useMessages(threadId);
  const t = thread.data;

  if (thread.isLoading) return <ConversationSkeleton className={className} />;
  if (!t) {
    const missing = thread.error instanceof ApiError && thread.error.status === 404;
    return (
      <section aria-label="Conversation" className={cn('flex flex-1 flex-col gap-4 p-6', className)}>
        <BackLink />
        <Banner tone="danger" title={missing ? 'This conversation isn’t available' : 'We couldn’t load this conversation'}>
          {missing ? 'It may have been removed, or it belongs to another account.' : errorMessage(thread.error)}
        </Banner>
      </section>
    );
  }

  const loaded = messages.data?.pages.flatMap((p) => p.items).reverse() ?? [];
  return (
    <div className={cn('flex min-h-0 min-w-0 flex-1', className)}>
      <section aria-label={`Conversation with ${t.other.displayName}`} className="flex min-h-0 min-w-0 flex-[999_1_480px] flex-col">
        <Header thread={t} />
        <BookingCard thread={t} compact className="xl:hidden" />
        <MessageList
          thread={t}
          messages={loaded}
          loading={messages.isLoading}
          error={messages.isError && !messages.data}
          hasMore={!!messages.hasNextPage}
          loadingMore={messages.isFetchingNextPage}
          onLoadMore={() => void messages.fetchNextPage()}
          onRetry={() => void messages.refetch()}
        />
        <Composer thread={t} />
      </section>
      <BookingCard thread={t} className="hidden w-[300px] flex-none border-l border-line xl:flex" />
    </div>
  );
}

function BackLink() {
  return (
    <Link href="/inbox" className="inline-flex min-h-11 items-center gap-1 font-medium lg:hidden">
      <ChevronLeft aria-hidden className="size-4" />
      All messages
    </Link>
  );
}

function Header({ thread: t }: { thread: ThreadDto }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-6 sm:py-4">
      <div className="flex min-w-0 items-center gap-2">
        <Link href="/inbox" aria-label="All messages" className="inline-flex size-11 flex-none items-center justify-center rounded-full text-ink hover:bg-subtle lg:hidden">
          <ChevronLeft aria-hidden className="size-5" />
        </Link>
        <div className="min-w-0">
          <h2 className="m-0 truncate text-lg font-semibold">{t.other.displayName}</h2>
          <p className="m-0 truncate text-sm text-muted">{threadContext(t)}</p>
        </div>
      </div>
      <ReportButton thread={t} />
    </div>
  );
}

function ReportButton({ thread: t }: { thread: ThreadDto }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const report = useReportThread(t.id);
  if (t.reported) {
    return (
      <Button variant="outline" disabled>
        Reported
      </Button>
    );
  }
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title="Report this conversation"
      description="Tell us what happened. Our team reviews reports, usually within a day."
      trigger={<Button variant="outline">Report</Button>}
    >
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          report.mutate(reason, {
            onSuccess: () => {
              setOpen(false);
              toast.success('Thanks. Our team will look at this conversation.');
            },
          });
        }}
      >
        <Label htmlFor={`report-${t.id}`}>What’s wrong?</Label>
        <Textarea id={`report-${t.id}`} rows={4} maxLength={500} required value={reason} onChange={(e) => setReason(e.target.value)} />
        {report.isError && (
          <p role="alert" className="m-0 text-sm text-danger-ink">
            {errorMessage(report.error)}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="dark" loading={report.isPending} disabled={!reason.trim()}>
            Send report
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

function MessageList({
  thread: t,
  messages,
  loading,
  error,
  hasMore,
  loadingMore,
  onLoadMore,
  onRetry,
}: {
  thread: ThreadDto;
  messages: MessageDto[];
  loading: boolean;
  error: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onRetry: () => void;
}) {
  const box = useRef<HTMLOListElement>(null);
  const nearBottom = useRef(true);
  const items = useMemo(() => timeline(messages, t, !hasMore), [messages, t, hasMore]);
  const newest = messages[messages.length - 1];
  const visible = useTabVisible();
  const { mutate: markThreadRead } = useMarkRead(t.id);
  const markedFor = useRef<string | null>(null);

  // Follow new messages unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = box.current;
    if (el && (nearBottom.current || newest?.mine)) el.scrollTop = el.scrollHeight;
  }, [newest?.id, newest?.mine]);

  // Read once per newest message while the tab is in front.
  useEffect(() => {
    if (t.unreadCount > 0 && visible && newest && markedFor.current !== newest.id) {
      markedFor.current = newest.id;
      markThreadRead();
    }
  }, [t.unreadCount, newest, visible, markThreadRead]);

  // "Seen" under my latest message once the other side read it.
  const lastMine = [...messages].reverse().find((m) => m.mine);
  const seenId = lastMine && t.otherLastReadAt && t.otherLastReadAt >= lastMine.createdAt ? lastMine.id : null;

  return (
    <ol
      ref={box}
      aria-label="Messages"
      aria-live="polite"
      onScroll={(e) => {
        const el = e.currentTarget;
        nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="m-0 flex min-h-0 flex-1 list-none flex-col gap-3 overflow-y-auto bg-canvas px-4 py-5 sm:px-6"
    >
      {hasMore && (
        <li className="flex justify-center">
          <Button variant="ghost" size="sm" loading={loadingMore} onClick={onLoadMore}>
            Load earlier messages
          </Button>
        </li>
      )}
      {loading ? (
        [0, 1, 2].map((i) => (
          <li key={i} className={cn('flex', i % 2 ? 'justify-end' : 'justify-start')}>
            <Skeleton className="h-14 w-2/3 rounded-[16px]" />
          </li>
        ))
      ) : error ? (
        <li role="alert" className="flex flex-col items-center gap-2 text-sm">
          We couldn’t load the messages.
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </li>
      ) : items.length === 0 ? (
        <li className="m-auto max-w-sm text-center text-muted">
          Say hello to {t.other.firstName}. Ask about the room, the neighbourhood or check-in.
        </li>
      ) : (
        items.map((item) =>
          item.kind === 'system' ? (
            <li key={item.id} className="flex justify-center">
              <p className="m-0 max-w-[520px] rounded-full bg-subtle px-3.5 py-2 text-center text-[13px] text-ink-2">{item.text}</p>
            </li>
          ) : (
            <Bubble key={item.m.id} m={item.m} name={t.other.firstName} seen={item.m.id === seenId} />
          ),
        )
      )}
    </ol>
  );
}

function Bubble({ m, name, seen }: { m: MessageDto; name: string; seen: boolean }) {
  return (
    <li className={cn('flex', m.mine ? 'justify-end' : 'justify-start')}>
      <div className={cn('flex max-w-[85%] flex-col gap-1 sm:max-w-[70%]', m.mine ? 'items-end' : 'items-start')}>
        <p
          className={cn(
            'm-0 rounded-[16px] px-3.5 py-2.5 break-words whitespace-pre-wrap',
            m.mine ? 'bg-brand text-white' : 'border border-line bg-surface text-ink',
          )}
        >
          {m.body}
        </p>
        {m.masked && <span className="text-xs font-medium text-warn-ink">Contact details hidden until the booking is confirmed</span>}
        <span className="text-xs text-muted">
          {m.mine ? 'You' : name} · {messageTime(m.createdAt)}
          {seen && ' · Seen'}
        </span>
      </div>
    </li>
  );
}

function Composer({ thread: t }: { thread: ThreadDto }) {
  const [draft, setDraft] = useState('');
  const send = useSendMessage(t.id);
  const id = `compose-${t.id}`;
  if (t.other.deleted) {
    return <p className="m-0 border-t border-line px-6 py-4 text-sm text-muted">This person deleted their account, so you can’t reply.</p>;
  }
  const submit = () => {
    const body = draft.trim();
    if (!body || send.isPending) return;
    send.mutate(body, { onSuccess: () => setDraft('') });
  };
  return (
    <form
      className="flex flex-col gap-2 border-t border-line px-4 py-3 sm:px-6 sm:py-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <Label htmlFor={id}>Message {t.other.firstName}</Label>
      <Textarea
        id={id}
        rows={3}
        value={draft}
        maxLength={MESSAGE_MAX_LENGTH}
        placeholder="Write a message"
        onChange={(e) => setDraft(e.target.value)}
        // Ctrl/Cmd+Enter sends; Enter stays a new line (safe for Thai input).
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
        aria-describedby={`${id}-hint`}
        className="resize-y"
      />
      {send.isError && (
        <p role="alert" className="m-0 text-sm text-danger-ink">
          {errorMessage(send.error)}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span id={`${id}-hint`} className="text-[13px] text-muted">
          {maskHint(t)}
        </span>
        <Button type="submit" loading={send.isPending} disabled={!draft.trim()} className="px-[22px]">
          Send
        </Button>
      </div>
    </form>
  );
}

function ConversationSkeleton({ className }: { className?: string }) {
  return (
    <section aria-label="Conversation" aria-busy className={cn('flex flex-1 flex-col', className)}>
      <div className="border-b border-line px-6 py-4">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="mt-2 h-4 w-64" />
      </div>
      <div className="flex flex-1 flex-col gap-3 bg-canvas p-6">
        <Skeleton className="h-14 w-2/3 rounded-[16px]" />
        <Skeleton className="h-14 w-1/2 self-end rounded-[16px]" />
      </div>
    </section>
  );
}
