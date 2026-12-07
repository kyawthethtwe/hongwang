import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuditView } from '@/components/admin/audit-view';

export const metadata: Metadata = { title: 'Admin · Audit log' };

export default function Page() {
  return (
    <Suspense>
      <AuditView />
    </Suspense>
  );
}
