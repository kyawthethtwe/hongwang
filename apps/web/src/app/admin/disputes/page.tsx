import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DisputesView } from '@/components/admin/disputes-view';

export const metadata: Metadata = { title: 'Admin · Disputes' };

export default function Page() {
  return (
    <Suspense>
      <DisputesView />
    </Suspense>
  );
}
