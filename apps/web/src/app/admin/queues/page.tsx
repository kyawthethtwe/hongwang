import type { Metadata } from 'next';
import { QueueBoardRedirect } from '@/components/admin/queue-board-redirect';

export const metadata: Metadata = { title: 'Admin · Queues' };

export default function Page() {
  return <QueueBoardRedirect />;
}
