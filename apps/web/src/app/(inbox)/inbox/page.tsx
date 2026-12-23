import type { Metadata } from 'next';
import { InboxView } from '@/components/inbox/inbox-view';

export const metadata: Metadata = { title: 'Inbox' };

/** Inbox (design B3) with no conversation open. Sign-in is enforced by src/proxy.ts. */
export default function InboxPage() {
  return <InboxView />;
}
