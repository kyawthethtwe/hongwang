import type { Metadata } from 'next';
import { ReviewView } from '@/components/reviews/review-view';

export const metadata: Metadata = { title: 'Review your stay' };

/** Guest review (design B4). */
export default async function TripReviewPage({ params }: { params: Promise<{ bookingId: string }> }) {
  const { bookingId } = await params;
  return (
    <main className="mx-auto box-border w-full max-w-[760px] px-4 pt-5 pb-16 sm:px-10">
      <ReviewView bookingId={bookingId} backHref="/trips" backLabel="All trips" />
    </main>
  );
}
