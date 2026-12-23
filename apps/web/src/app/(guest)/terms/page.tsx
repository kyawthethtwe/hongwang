import {
  CANCELLATION_POLICY_INFO,
  GUEST_SERVICE_FEE_RATE,
  HOST_CANCELLATION_FEE_RATE,
  HOST_FEE_RATE,
  MONTHLY_NOTICE_DAYS,
  PAYMENT_HOLD_TTL_MS,
  RENT_GRACE_DAYS,
  RENT_NOTICE_DAYS,
} from '@hongwang/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '@/components/legal/legal-page';
import { percent } from '@/lib/format';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = pageMetadata({
  title: 'Terms',
  description: 'The rules for booking, paying, monthly rent, deposits and cancelling on Hongwang.',
  path: '/terms',
});

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms"
      updated="23 December 2026"
      intro="Hongwang is a portfolio project. The rooms and hosts are made up, and payments run in test mode, so nothing here can be booked for real and no real money changes hands. These are the rules the app follows."
    >
      <LegalSection
        title="Your account"
        points={[
          'Use your own details and keep your password to yourself.',
          'We ask hosts for an ID card or passport. A room shows “ID verified” once our team has checked it.',
          'Don’t post anything false, unlawful or unkind. We can hide a listing, a review or an account that does.',
        ]}
      />
      <LegalSection
        title="Booking and paying"
        points={[
          `When you reserve, the dates are held for ${PAYMENT_HOLD_TTL_MS / 60_000} minutes while you pay. The price is locked from that moment.`,
          'Some hosts approve each request first. You aren’t charged unless they accept.',
          `Guests pay a service fee of ${percent(GUEST_SERVICE_FEE_RATE)} on nightly stays and none on monthly stays. Hosts pay ${percent(HOST_FEE_RATE)} of the nights or the rent.`,
        ]}
      />
      <LegalSection
        title="Cancelling a nightly stay"
        points={[
          ...Object.values(CANCELLATION_POLICY_INFO).map((p) => (
            <>
              <strong>{p.label}:</strong> {p.summary}
            </>
          )),
          'Each room shows its own policy before you book. The cleaning fee comes back when you cancel before check-in; the service fee only with a full refund.',
          `If a host cancels, you get everything back and the host pays a fee of ${percent(HOST_CANCELLATION_FEE_RATE)} of their payout.`,
        ]}
      />
      <LegalSection
        title="Monthly stays"
        points={[
          `Rent is due on the day each month starts. We send a notice ${RENT_NOTICE_DAYS} days before.`,
          `If rent is still unpaid ${RENT_GRACE_DAYS} days after it was due, the stay ends.`,
          `Give ${MONTHLY_NOTICE_DAYS} days’ notice to leave early. You pay only for the days you stay in your last month.`,
          'Hongwang holds the deposit, up to 2 months’ rent, and returns it within 7 days of moving out. A host who wants to keep part of it has to list what for, and you can ask our team to decide.',
          'You pay the host directly for electricity and water, at the rates on the listing.',
        ]}
      />
      <LegalSection
        title="If something goes wrong"
        points={[
          'Message your host first, then report a problem from your trip. We hold the host’s payout while we look at it.',
          <>
            How we handle your information is in the <Link href="/privacy">privacy policy</Link>.
          </>,
        ]}
      />
    </LegalPage>
  );
}
