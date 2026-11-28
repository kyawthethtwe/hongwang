import type { Metadata } from 'next';
import { InboxView } from '@/components/inbox/inbox-view';

export const metadata: Metadata = { title: 'Inbox' };

/** One conversation (design B3). Sign-in is enforced by src/proxy.ts. */
export default async function ThreadPage({ params }: { params: Promise<{ threadId: string }> }) {
  const { threadId } = await params;
  return <InboxView threadId={threadId} />;
}
