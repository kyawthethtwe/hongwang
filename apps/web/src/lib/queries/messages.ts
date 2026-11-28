'use client';

import type { MessageDto, Page, StartThreadInput, ThreadDto, UnreadCountDto } from '@hongwang/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { useInboxLive } from '@/lib/live/inbox-live';

/** Inbox queries. Owner: Messages module. The live stream refreshes them; they poll when it's down. */
export const messageKeys = {
  all: ['inbox'] as const,
  threads: ['inbox', 'threads'] as const,
  unread: ['inbox', 'unread'] as const,
  thread: (id: string) => ['inbox', 'thread', id] as const,
  messages: (id: string) => ['inbox', 'thread', id, 'messages'] as const,
};

/** Polls only while the stream is down. */
function usePollMs(ms: number): number | false {
  return useInboxLive().connected ? false : ms;
}

export function useThreads() {
  return useQuery({
    queryKey: messageKeys.threads,
    queryFn: ({ signal }) => apiFetch<ThreadDto[]>('/threads', { signal }),
    refetchInterval: usePollMs(30_000),
  });
}

export function useUnreadCount(enabled: boolean) {
  return useQuery({
    queryKey: messageKeys.unread,
    queryFn: ({ signal }) => apiFetch<UnreadCountDto>('/threads/unread', { signal }),
    enabled,
    refetchInterval: usePollMs(60_000),
  });
}

export function useThread(id: string, opts: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: messageKeys.thread(id),
    queryFn: ({ signal }) => apiFetch<ThreadDto>(`/threads/${id}`, { signal }),
    enabled: !!id && (opts.enabled ?? true),
    refetchInterval: usePollMs(15_000),
  });
}

/** Newest page first; the view reverses for display. */
export function useMessages(id: string) {
  return useInfiniteQuery({
    queryKey: messageKeys.messages(id),
    queryFn: ({ signal, pageParam }) => apiFetch<Page<MessageDto>>(`/threads/${id}/messages`, { query: { cursor: pageParam, limit: 50 }, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: usePollMs(5_000),
  });
}

export function useSendMessage(threadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => apiFetch<MessageDto>(`/threads/${threadId}/messages`, { method: 'POST', body: { body } }),
    onSuccess: (msg) => {
      // Show it now; the stream's refetch confirms it.
      qc.setQueryData<InfiniteData<Page<MessageDto>>>(messageKeys.messages(threadId), (data) =>
        data && !data.pages[0]?.items.some((m) => m.id === msg.id)
          ? { ...data, pages: [{ ...data.pages[0]!, items: [msg, ...data.pages[0]!.items] }, ...data.pages.slice(1)] }
          : data,
      );
      void qc.invalidateQueries({ queryKey: messageKeys.threads });
      void qc.invalidateQueries({ queryKey: messageKeys.thread(threadId) });
    },
  });
}

export function useMarkRead(threadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch(`/threads/${threadId}/read`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: messageKeys.unread });
      void qc.invalidateQueries({ queryKey: messageKeys.threads });
      void qc.invalidateQueries({ queryKey: messageKeys.thread(threadId) });
    },
  });
}

export function useReportThread(threadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) => apiFetch(`/threads/${threadId}/report`, { method: 'POST', body: { reason } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: messageKeys.thread(threadId) }),
  });
}

/** Opens (or creates) the thread for a listing or booking. */
export function useStartThread() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StartThreadInput) => apiFetch<ThreadDto>('/threads', { method: 'POST', body: input }),
    onSuccess: (thread) => qc.setQueryData(messageKeys.thread(thread.id), thread),
  });
}
