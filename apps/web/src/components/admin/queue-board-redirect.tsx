'use client';

import { useEffect, useState } from 'react';
import { Banner } from '@/components/ui/feedback';
import { apiFetch, errorMessage } from '@/lib/api/client';

/** The API serves Bull Board itself; this page refreshes the session first, then hands over. */
export const QUEUE_BOARD_URL = '/api/admin/queues';

export function QueueBoardRedirect() {
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    apiFetch('/admin/summary')
      .then(() => window.location.replace(QUEUE_BOARD_URL))
      .catch(setError);
  }, []);
  return error ? (
    <Banner tone="danger">{errorMessage(error)}</Banner>
  ) : (
    <p role="status" className="m-0 text-ink-2">
      Opening the queue dashboard…
    </p>
  );
}
