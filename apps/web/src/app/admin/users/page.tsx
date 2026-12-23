import type { Metadata } from 'next';
import { Suspense } from 'react';
import { UsersView } from '@/components/admin/users-view';

export const metadata: Metadata = { title: 'Admin · Users' };

export default function Page() {
  return (
    <Suspense>
      <UsersView />
    </Suspense>
  );
}
