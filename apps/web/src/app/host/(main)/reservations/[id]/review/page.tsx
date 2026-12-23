import type { Metadata } from 'next';
import { ReviewView } from '@/components/reviews/review-view';

export const metadata: Metadata = { title: 'Review your guest' };

/** The host's review of the guest (design B4, host side). */
export default async function GuestReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="mx-auto box-border w-full max-w-[760px] px-4 pt-5 pb-16 sm:px-10">
      <ReviewView bookingId={id} backHref={`/host/reservations/${id}`} backLabel="Back to the reservation" />
    </main>
  );
}
