'use client';

import type { InboxEvent } from '@hongwang/shared';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { ApiError, apiFetch } from '@/lib/api/client';
import { sessionKey, useSession } from '@/lib/auth/session';

/** Same keys as lib/queries/messages.ts (not imported, to avoid a cycle). */
const INBOX = ['inbox'] as const;
const keysFor = (threadId: string) => [
  ['inbox', 'unread'],
  ['inbox', 'threads'],
  ['inbox', 'thread', threadId],
];

const InboxLiveContext = createContext<{ connected: boolean }>({ connected: false });

/** Inbox queries poll while `connected` is false. */
export const useInboxLive = () => useContext(InboxLiveContext);

function subscribeVisibility(cb: () => void) {
  document.addEventListener('visibilitychange', cb);
  return () => document.removeEventListener('visibilitychange', cb);
}
/** True while the tab is in front (false during server rendering). */
export const useTabVisible = () =>
  useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === 'visible',
    () => false,
  );

/** Live inbox (SSE): one stream per visible tab; reconnects with backoff after a session refresh. */
export function InboxLiveProvider({ children }: { children: React.ReactNode }) {
  const { user } = useSession();
  const qc = useQueryClient();
  const visible = useTabVisible();
  const [connected, setConnected] = useState(false);
  const userId = user?.id;

  useEffect(() => {
    if (!userId || !visible) return;
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const onEvent = (e: MessageEvent<string>) => {
      let event: InboxEvent;
      try {
        event = JSON.parse(e.data) as InboxEvent;
      } catch {
        return;
      }
      for (const queryKey of keysFor(event.threadId)) void qc.invalidateQueries({ queryKey });
      if (event.type === 'message') void qc.invalidateQueries({ queryKey: ['inbox', 'thread', event.threadId, 'messages'] });
    };

    const reconnect = () => {
      const delay = Math.min(30_000, 1000 * 2 ** attempt++);
      retry = setTimeout(() => {
        // apiFetch refreshes the token; a 401 here means signed out.
        apiFetch('/auth/me').then(connect, (err: unknown) => {
          if (err instanceof ApiError && err.status === 401) void qc.invalidateQueries({ queryKey: sessionKey });
          else reconnect();
        });
      }, delay);
    };

    function connect() {
      if (stopped) return;
      es = new EventSource('/api/threads/events');
      es.addEventListener('ready', () => {
        attempt = 0;
        setConnected(true);
        // Catch up on anything missed while disconnected.
        void qc.invalidateQueries({ queryKey: INBOX });
      });
      es.addEventListener('message', onEvent);
      es.addEventListener('read', onEvent);
      es.onerror = () => {
        setConnected(false);
        if (es?.readyState === EventSource.CLOSED) {
          es.close();
          reconnect();
        }
        // Otherwise the browser retries by itself.
      };
    }

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      es?.close();
      setConnected(false);
    };
  }, [userId, visible, qc]);

  return <InboxLiveContext.Provider value={{ connected }}>{children}</InboxLiveContext.Provider>;
}
