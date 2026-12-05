import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ListingReviewsView } from '@/components/admin/listings-view';

export const metadata: Metadata = { title: 'Admin · Listing reviews' };

export default function Page() {
  return (
    <Suspense>
      <ListingReviewsView />
    </Suspense>
  );
}
