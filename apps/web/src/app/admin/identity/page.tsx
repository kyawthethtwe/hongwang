import type { Metadata } from 'next';
import { Suspense } from 'react';
import { IdentityChecksView } from '@/components/admin/identity-view';

export const metadata: Metadata = { title: 'Admin · Identity checks' };

export default function Page() {
  return (
    <Suspense>
      <IdentityChecksView />
    </Suspense>
  );
}
