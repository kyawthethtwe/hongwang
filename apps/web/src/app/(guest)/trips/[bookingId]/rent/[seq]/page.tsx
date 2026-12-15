import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RentPayView } from '@/components/booking/rent-pay-view';

export const metadata: Metadata = { title: 'Pay your rent' };

/** Pay one month's rent (M5 batch 2), linked from the rent emails. Stripe returns here after a redirect step. */
export default async function RentPayPage({
  params,
  searchParams,
}: {
  params: Promise<{ bookingId: string; seq: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ bookingId, seq }, query] = await Promise.all([params, searchParams]);
  const n = Number(seq);
  if (!Number.isInteger(n) || n < 2 || n > 12) notFound();
  const status = typeof query.redirect_status === 'string' ? query.redirect_status : null;
  return <RentPayView bookingId={bookingId} seq={n} returnedFromStripe={status === 'succeeded' || status === 'processing'} />;
}
