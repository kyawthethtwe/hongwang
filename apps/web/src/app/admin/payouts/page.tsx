import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PayoutsView } from '@/components/admin/payouts-view';

export const metadata: Metadata = { title: 'Admin · Payouts' };

export default function Page() {
  return (
    <Suspense>
      <PayoutsView />
    </Suspense>
  );
}
