'use client';

import { DISPUTE_REASON_LABELS, todayInBangkok, type BookingDto } from '@hongwang/shared';
import { format, parseISO } from 'date-fns';
import { BadgeCheck, ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { formatDay, formatStay, formatStayShort, formatTHB, pluralize } from '@/lib/format';
import { useHostReservation } from '@/lib/queries/host';
import { MessageButton } from '@/components/inbox/message-button';
import { GuestRating, ReviewAction } from '@/components/reviews/review-action';
import { Banner } from '@/components/ui/feedback';
import { Avatar, PageTitle } from '@/components/ui/surfaces';
import { CancelReservationDialog } from './cancel-reservation-dialog';
import { MoveOutPanel } from './move-out-panel';
import { PageSkeleton, QueryError } from './query-state';
import { RentTable } from './rent-table';
import { RequestActions } from './request-actions';
import { SpecialOfferDialog } from './special-offer-dialog';
import { BookingStatusBadge } from './status-badge';
import { leftUntil, useNow } from './use-now';
import { stayLength } from '@/components/booking/booking-format';

const card = 'rounded-panel border border-line bg-surface p-5';

function StatusBanner({ b }: { b: BookingDto }) {
  const first = b.guest.firstName;
  const dates = formatStayShort(b.checkIn, b.checkOut);
  if (b.status === 'cancelled') {
    if (b.cancelledBy === 'host') {
      return (
        <Banner tone="danger" title="Reservation cancelled." icon={false} className="mb-6">
          {first} gets a full refund{b.refundAmount !== null ? ` of ${formatTHB(b.refundAmount)}` : ''}.
          {b.hostPenalty ? ` A ${formatTHB(b.hostPenalty)} fee comes out of your next payout.` : ''}
        </Banner>
      );
    }
    return (
      <Banner tone="danger" title="Reservation cancelled." icon={false} className="mb-6">
        {b.cancelledBy === 'guest' ? `${first} cancelled ${dates}.` : `This stay was cancelled by Hongwang support.`}
        {b.refundAmount !== null ? ` Refund to the guest: ${formatTHB(b.refundAmount)}.` : ''} {dates} are open for
        booking again.
      </Banner>
    );
  }
  if (b.status === 'rejected') {
    return (
      <Banner tone="info" className="mb-6">
        You declined this request. {first} wasn’t charged.
      </Banner>
    );
  }
  if (b.status === 'expired') {
    return (
      <Banner tone="info" className="mb-6">
        {b.offer
          ? `${first} didn’t accept your offer in time, so the request expired. ${first} wasn’t charged.`
          : b.requestExpiresAt && !b.holdExpiresAt
          ? `This request expired before it was answered. ${first} wasn’t charged.`
          : `${first} didn’t pay in time, so the dates were released. Nobody was charged.`}
      </Banner>
    );
  }
  return null;
}

/** A guest's problem report or a card chargeback on this stay (M4). */
function DisputeBanner({ b }: { b: BookingDto }) {
  const d = b.dispute;
  if (!d) return null;
  const first = b.guest.firstName;
  if (d.status === 'open') {
    return (
      <Banner
        tone="warn"
        title={d.source === 'guest' ? `${first} reported a problem: ${d.reason ? DISPUTE_REASON_LABELS[d.reason].toLowerCase() : 'see below'}.` : `${first}’s bank disputed the card payment.`}
        className="mb-6"
      >
        {d.source === 'guest' ? (
          <>
            Your payout is on hold while our team looks into it ({d.ref}). If you can help, reply to {first} in your inbox: we read the
            conversation. {d.description && <span className="mt-1.5 block">“{d.description}”</span>}
          </>
        ) : (
          'Your payout is on hold until the bank decides. We send the evidence we have from the booking.'
        )}
      </Banner>
    );
  }
  const refund = d.refundAmount ? formatTHB(d.refundAmount) : null;
  return (
    <Banner tone="info" title={d.source === 'guest' ? `We decided on ${first}’s report (${d.ref}).` : 'The chargeback is closed.'} className="mb-6">
      {d.decision === 'none'
        ? d.source === 'guest'
          ? `No refund for ${first}: your payout is no longer on hold.`
          : 'The bank decided in your favour, so your payout goes ahead.'
        : d.source === 'chargeback'
          ? 'The bank decided for the guest, so there is no payout for this stay.'
          : d.decision === 'full'
            ? `${first} gets ${refund ?? 'a full refund'} back, so there is no payout for this stay.`
            : `${first} gets ${refund ?? 'a refund'} back; the rest of your payout is no longer on hold.`}
      {d.note && <span className="mt-1.5 block">“{d.note}”</span>}
    </Banner>
  );
}

function Manage({ b }: { b: BookingDto }) {
  const now = useNow(15_000);
  const today = todayInBangkok(new Date(now));
  const first = b.guest.firstName;
  let body: React.ReactNode;
  if (b.status === 'requested') {
    body = (
      <>
        <p className="m-0 text-ink-2">
          {b.offer
            ? `You offered ${formatTHB(b.offer.nightsTotal)} for the nights, so ${first} pays ${formatTHB(b.offer.total)} in total.${b.requestExpiresAt ? ` ${first} has ${leftUntil(b.requestExpiresAt, now)} to accept.` : ''} The dates aren’t held until then.`
            : `${first} is waiting for your answer${b.requestExpiresAt ? `. Respond within ${leftUntil(b.requestExpiresAt, now)} or the request expires.` : '.'}`}
        </p>
        <RequestActions booking={b} className="max-w-md" />
        {!b.monthly && <SpecialOfferDialog booking={b} />}
      </>
    );
  } else if (b.status === 'payment_hold') {
    body = (
      <p className="m-0 text-ink-2">
        The dates are held while {first} pays
        {b.holdExpiresAt ? ` (${leftUntil(b.holdExpiresAt, now)} left)` : ''}. If payment doesn’t arrive in time,
        they’re released and nobody is charged.
      </p>
    );
  } else if (b.dispute?.status === 'open' && (b.status === 'confirmed' || b.status === 'completed')) {
    body = <p className="m-0 text-ink-2">Nothing to do while our team looks into the problem. Cancelling is paused until then.</p>;
  } else if (b.dispute && b.status === 'confirmed') {
    body = <p className="m-0 text-ink-2">Our team settled the refund for this stay, so there’s nothing to change.</p>;
  } else if (b.monthly && b.status === 'confirmed' && today >= b.checkIn) {
    body = <p className="m-0 text-ink-2">{first} has moved in, so this stay can’t be cancelled.</p>;
  } else if (b.status === 'confirmed' && b.checkOut > today) {
    body = (
      <div className="flex flex-wrap gap-2">
        <CancelReservationDialog booking={b} />
      </div>
    );
  } else if (b.status === 'completed') {
    body = <ReviewAction booking={b} />;
  } else {
    body = <p className="m-0 text-muted">Nothing to do for this reservation.</p>;
  }
  return (
    <section aria-labelledby="manage-title" className={`${card} flex flex-col gap-3`}>
      <h2 id="manage-title" className="m-0 font-display text-lg font-medium">
        Manage
      </h2>
      {body}
    </section>
  );
}

function Payout({ b }: { b: BookingDto }) {
  const p = b.pricing;
  const prices = new Set(p.nightly.map((n) => n.price));
  const nightsLabel = b.monthly
    ? 'First month’s rent'
    : prices.size === 1
      ? `${formatTHB(p.nightly[0]!.price)} × ${pluralize(b.nights, 'night')}`
      : pluralize(b.nights, 'night');
  const payout = b.payout;
  const live = payout && payout.status !== 'cancelled';
  const refunded = live ? p.hostPayout - payout.amount : 0;
  const fees = live ? payout.amount - payout.net : 0;
  const youGet = payout ? (live ? payout.net : 0) : b.status === 'requested' || b.status === 'payment_hold' ? p.hostPayout : 0;
  const row = 'flex justify-between gap-3';
  return (
    <aside aria-labelledby="payout-title" className="min-w-0 flex-[1_1_320px]">
      <div className={`${card} flex flex-col gap-3.5`}>
        <h2 id="payout-title" className="m-0 font-display text-lg font-medium">
          Your payout
        </h2>
        <dl className="m-0 flex flex-col gap-2.5">
          <div className={row}>
            <dt className="text-ink-2">{nightsLabel}</dt>
            <dd className="m-0 font-tabular">{formatTHB(p.nightsSubtotal)}</dd>
          </div>
          {p.weeklyDiscount > 0 && (
            <div className={row}>
              <dt className="text-ink-2">Weekly discount</dt>
              <dd className="m-0 font-tabular">{formatTHB(-p.weeklyDiscount)}</dd>
            </div>
          )}
          {p.offerDiscount > 0 && (
            <div className={row}>
              <dt className="text-ink-2">Special offer</dt>
              <dd className="m-0 font-tabular">{formatTHB(-p.offerDiscount)}</dd>
            </div>
          )}
          {!b.monthly && (
            <div className={row}>
              <dt className="text-ink-2">Cleaning fee</dt>
              <dd className="m-0 font-tabular">{formatTHB(p.cleaningFee)}</dd>
            </div>
          )}
          <div className={row}>
            <dt className="text-ink-2">{b.monthly ? 'Host fee (5% of rent)' : 'Host fee (5% of nights)'}</dt>
            <dd className="m-0 font-tabular">{formatTHB(-p.hostFee)}</dd>
          </div>
          {refunded > 0 && (
            <div className={row}>
              <dt className="text-ink-2">Your share of {b.guest.firstName}’s refund</dt>
              <dd className="m-0 font-tabular">{formatTHB(-refunded)}</dd>
            </div>
          )}
          {fees > 0 && (
            <div className={row}>
              <dt className="text-ink-2">Cancellation fees taken off</dt>
              <dd className="m-0 font-tabular">{formatTHB(-fees)}</dd>
            </div>
          )}
          <div className={`${row} border-t border-line pt-3 font-semibold`}>
            <dt>You get</dt>
            <dd className="m-0 font-tabular">{formatTHB(youGet)}</dd>
          </div>
        </dl>
        <p className="m-0 text-sm text-ink-2">{payoutNote(b)}</p>
        <Link href="/host/earnings" className="text-sm font-medium">
          See all payouts
        </Link>
      </div>
    </aside>
  );
}

const bangkokDay = (iso: string) => formatDay(todayInBangkok(new Date(iso)));

function payoutNote(b: BookingDto): string {
  const p = b.payout;
  if (!p) {
    if (b.status === 'requested' && b.offer) return `If ${b.guest.firstName} accepts your offer, you get ${formatTHB(b.offer.hostPayout)} instead.`;
    if (b.status === 'requested' || b.status === 'payment_hold') return 'Paid out 24 hours after check-in, once the guest has paid.';
    return 'No payout: this booking didn’t go ahead.';
  }
  switch (p.status) {
    case 'cancelled':
      return b.hostPenalty ? `No payout for this stay. The ${formatTHB(b.hostPenalty)} fee comes off your next payout.` : 'No payout for this stay.';
    case 'scheduled':
      return `${b.status === 'cancelled' ? `${b.guest.firstName} cancelled and got part of the money back. ` : ''}Releases ${bangkokDay(p.releaseAt)}, 24 hours after check-in.`;
    case 'on_hold':
      return b.dispute?.source === 'chargeback'
        ? 'On hold until the guest’s bank decides the chargeback.'
        : 'On hold while our team looks into the problem the guest reported.';
    case 'released':
      return `Released ${bangkokDay(p.releaseAt)}. We’re sending it to your bank.`;
    case 'failed':
      return 'The bank sent this payout back. Check your bank details on Earnings.';
    case 'paid':
      return `Paid ${bangkokDay(p.paidAt!)}.`;
  }
}

/** Host reservation detail (design C6). */
export function ReservationView({ id }: { id: string }) {
  const { data: b, error, isLoading, refetch } = useHostReservation(id);

  return (
    <>
      <Link href="/host" className="inline-flex min-h-11 items-center gap-1.5 font-medium no-underline">
        <ChevronLeft aria-hidden className="size-[18px]" />
        Today
      </Link>
      {isLoading ? (
        <PageSkeleton rows={3} />
      ) : error || !b ? (
        <QueryError error={error} retry={() => void refetch()} what="this reservation" />
      ) : (
        <>
          <div className="mt-2 mb-1 flex flex-wrap items-center gap-3">
            <PageTitle>
              {b.guest.displayName} · {stayLength(b)}
            </PageTitle>
            <BookingStatusBadge booking={b} className="px-3 text-[13px]" />
          </div>
          <p className="m-0 mb-6 text-ink-2">
            {b.listing.title} · {formatStay(b.checkIn, b.checkOut)} · {pluralize(b.guests, 'guest')} · Ref {b.ref}
          </p>
          <StatusBanner b={b} />
          <DisputeBanner b={b} />

          <div className="flex flex-wrap items-start gap-8">
            <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
              <section aria-label="Guest" className={`${card} flex flex-wrap items-center gap-4`}>
                <Avatar
                  name={b.guest.displayName}
                  initials={b.guest.initials}
                  src={b.guest.avatarUrl}
                  size={64}
                  className="bg-info-bg text-info-ink"
                />
                <div className="flex-[1_1_260px]">
                  <h2 className="m-0 text-[19px] font-semibold">{b.guest.displayName}</h2>
                  <p className="m-0 mt-0.5 flex flex-wrap items-center gap-1.5 text-ink-2">
                    {b.guest.identityVerified ? (
                      <>
                        <BadgeCheck aria-hidden className="size-4 text-brand" /> Identity verified
                      </>
                    ) : (
                      'Identity not verified yet'
                    )}{' '}
                    · Joined {format(parseISO(b.guest.joinedAt), 'yyyy')}
                  </p>
                  <GuestRating rating={b.guestRating} />
                  {b.guest.about && <p className="m-0 mt-1.5 text-ink-2">“{b.guest.about}”</p>}
                </div>
                <MessageButton target={{ bookingId: b.id }} name={b.guest.firstName} />
              </section>

              {b.message && (
                <section aria-label="Message from the guest" className={card}>
                  <h2 className="m-0 mb-2 font-display text-lg font-medium">{b.guest.firstName}’s message</h2>
                  <p className="m-0 text-ink-2">“{b.message}”</p>
                </section>
              )}

              <section aria-labelledby="stay-title" className={card}>
                <h2 id="stay-title" className="m-0 mb-3.5 font-display text-lg font-medium">
                  Stay details
                </h2>
                <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2">
                  <div>
                    <dt className="text-sm text-ink-2">Check-in</dt>
                    <dd className="m-0 mt-0.5 font-semibold">
                      {formatDay(b.checkIn)}
                      {b.unlocked ? ` from ${b.unlocked.checkInFrom}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-ink-2">Check-out</dt>
                    <dd className="m-0 mt-0.5 font-semibold">
                      {formatDay(b.checkOut)}
                      {b.unlocked ? ` by ${b.unlocked.checkOutBy}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-sm text-ink-2">Keycard code</dt>
                    <dd className="m-0 mt-0.5 font-semibold">Sent automatically on check-in day</dd>
                  </div>
                  <div>
                    <dt className="text-sm text-ink-2">Booked</dt>
                    <dd className="m-0 mt-0.5 font-semibold">
                      {format(parseISO(b.createdAt), 'EEE, MMM d, HH:mm')} · {b.instant ? 'Instant book' : 'Request to book'}
                    </dd>
                  </div>
                </dl>
              </section>

              {b.monthly && (b.status === 'confirmed' || b.status === 'completed') && (
                <>
                  <RentTable booking={b} />
                  <MoveOutPanel booking={b} />
                </>
              )}
              <Manage b={b} />
            </div>
            <Payout b={b} />
          </div>
        </>
      )}
    </>
  );
}
