import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ReportsView } from '@/components/admin/reports-view';

export const metadata: Metadata = { title: 'Admin · Reports' };

export default function Page() {
  return (
    <Suspense>
      <ReportsView />
    </Suspense>
  );
}
