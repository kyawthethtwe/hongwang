'use client';

import { addDays, ERROR_CODES, todayInBangkok, type BookingDto, type BookingOfferDto } from '@hongwang/shared';
import { Check, ChevronLeft, Lock } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ListingImage, tintFor } from '@/components/listings/listing-image';
import { MessageButton } from '@/components/inbox/message-button';
import { ReviewAction } from '@/components/reviews/review-action';
import { Button } from '@/components/ui/button';
import { Banner, Skeleton } from '@/components/ui/feedback';
import { Avatar } from '@/components/ui/surfaces';
import { ApiError, errorMessage } from '@/lib/api/client';
import { loginHref } from '@/lib/auth/next-path';
import { countdown, formatDay, formatStay, formatStayShort, formatTHB, pluralize } from '@/lib/format';
import { useAcceptOffer, useBooking } from '@/lib/queries/bookings';
import { formatMoment, hoursBefore, hoursLeft, listingHref, paidWith, payWindowLabel, stayLength } from './booking-format';
import { guestCanCancel, GuestStatusBadge } from './booking-status';
import { CancelBookingDialog } from './cancel-booking-dialog';
import { BookingPriceLines, PriceRow } from './price-lines';
import { MoveOutSection } from './move-out-section';
import { ReceiptButton } from './receipt-button';
import { RentSection } from './rent-section';
import { ReportProblem } from './report-problem';
import { StayTimeline, stayTimeline } from './stay-timeline';
import { useNow } from './use-now';

/** Owner: Bookings & Payments module. Trip detail and guest cancellation (design B2). */
export function TripDetailView({ bookingId, openCancel = false }: { bookingId: string; openCancel?: boolean }) {
  const query = useBooking(bookingId);
  const now = useNow(1000);
  const [cancelOpen, setCancelOpen] = useState(openCancel);
  const b = query.data;

  if (query.isLoading) {
    return (
      <main className="mx-auto box-border max-w-[1120px] px-4 pt-5 pb-14 sm:px-10" aria-busy>
        <Skeleton className="h-11 w-32" />
        <Skeleton className="mt-3 h-11 w-96 max-w-full" />
        <div className="mt-8 flex flex-wrap gap-12">
          <Skeleton className="h-96 min-w-0 flex-[999_1_520px]" />
          <Skeleton className="h-96 min-w-0 flex-[1_1_320px]" />
        </div>
      </main>
    );
  }
  if (query.error || !b) {
    const status = query.error instanceof ApiError ? query.error.status : 0;
    return (
      <main className="mx-auto box-border flex max-w-[1120px] flex-col gap-4 px-4 pt-10 pb-14 sm:px-10">
        <h1 className="m-0 font-display text-[34px] font-medium">
          {status === 401 ? 'Sign in to see this trip' : status === 404 ? 'We couldn’t find this trip' : 'Something went wrong'}
        </h1>
        <p className="m-0 text-ink-2">
          {status === 404 ? 'The link may be out of date, or the booking belongs to another account.' : errorMessage(query.error)}
        </p>
        <Button asChild className="self-start">
          {status === 401 ? <Link href={loginHref(`/trips/${bookingId}`)}>Sign in</Link> : <Link href="/trips">All trips</Link>}
        </Button>
      </main>
    );
  }

  const today = todayInBangkok();
  const host = b.host.firstName;
  // Once a monthly guest has moved in, the end of the stay changes under "Moving out".
  const movedIn = !!b.monthly && b.status === 'confirmed' && today >= b.checkIn;
  const canCancel = guestCanCancel(b) && !b.dispute && !movedIn;

  return (
    <main className="mx-auto box-border max-w-[1120px] px-4 pt-5 pb-14 sm:px-10">
      <Link href="/trips" className="inline-flex min-h-11 items-center gap-1.5 font-medium no-underline">
        <ChevronLeft aria-hidden className="size-[18px]" />
        All trips
      </Link>
      <div className="mt-2 mb-1 flex flex-wrap items-center gap-3">
        <h1 className="m-0 font-display text-[30px] leading-[1.2] font-medium tracking-[-0.01em] sm:text-[34px]">{b.listing.title}</h1>
        <GuestStatusBadge booking={b} now={now} className="px-3 text-[13px]" />
      </div>
      <p className="m-0 mb-6 text-ink-2">
        {formatStay(b.checkIn, b.checkOut)} · {stayLength(b)} · {pluralize(b.guests, 'guest')} · Booking ref {b.ref}
      </p>

      <StatusBanner booking={b} now={now} />

      <div className="flex flex-wrap items-start gap-12">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-7">
          <StayTimeline steps={stayTimeline(b, now, today)} />
          {b.monthly && (b.status === 'confirmed' || b.status === 'completed') && (
            <>
              <RentSection booking={b} />
              <MoveOutSection booking={b} />
            </>
          )}
          <GettingIn booking={b} />

          <section aria-labelledby="host-title" className="flex flex-wrap items-center gap-4 border-b border-line pb-6">
            <Avatar name={b.host.displayName} initials={b.host.initials} src={b.host.avatarUrl} size={52} />
            <div className="min-w-0 flex-[1_1_240px]">
              <h2 id="host-title" className="m-0 font-display text-lg font-medium">
                {host} is your host
              </h2>
              <p className="m-0 mt-0.5 text-ink-2">Ask anything about your stay</p>
            </div>
            <MessageButton target={{ bookingId: b.id }} name={host} variant="primary" />
          </section>

          <section aria-labelledby="manage-title" className="flex flex-col gap-3">
            <h2 id="manage-title" className="m-0 font-display text-xl font-medium">
              Manage booking
            </h2>
            {canCancel ? (
              <Button variant="danger-outline" className="self-start" aria-haspopup="dialog" aria-expanded={cancelOpen} onClick={() => setCancelOpen(true)}>
                {b.status === 'requested' ? 'Cancel request' : 'Cancel booking'}
              </Button>
            ) : movedIn && !b.dispute ? (
              <p className="m-0 text-ink-2">You’ve moved in, so this booking can’t be cancelled. To leave early or stay longer, see “Moving out” above.</p>
            ) : b.dispute && b.status === 'confirmed' ? (
              <p className="m-0 text-ink-2">
                {b.dispute.status === 'decided'
                  ? 'The refund for this stay is settled, so there’s nothing to change.'
                  : b.dispute.source === 'chargeback'
                    ? 'Cancelling is paused while your bank’s dispute of this payment is open.'
                    : 'Cancelling is paused while our team looks into the problem you reported.'}
              </p>
            ) : (
              b.status === 'completed' ? (
                <ReviewAction booking={b} />
              ) : (
                <p className="m-0 text-ink-2">This booking is closed, so there’s nothing to change.</p>
              )
            )}
          </section>

          <ReportProblem booking={b} now={now} />
        </div>

        <Receipt booking={b} />
      </div>

      {canCancel && <CancelBookingDialog booking={b} open={cancelOpen} onOpenChange={setCancelOpen} />}
    </main>
  );
}

function StatusBanner({ booking: b, now }: { booking: BookingDto; now: number }) {
  const host = b.host.firstName;
  const banner = (() => {
    switch (b.status) {
      case 'cancelled': {
        const lead = b.cancelledBy === 'host' ? `${host} cancelled this booking.` : 'Booking cancelled.';
        const money = b.refundAmount
          ? `${formatTHB(b.refundAmount)} is on its way back to ${paidWith(b.payment, true)} and should arrive within 5–10 business days.`
          : b.payment?.paidAt
            ? 'No refund applies under the cancellation policy.'
            : 'You weren’t charged.';
        return (
          <Banner tone="danger" icon={false} title={lead}>
            {money} The dates are open to other guests again.
          </Banner>
        );
      }
      case 'payment_hold': {
        const live = b.holdExpiresAt && Date.parse(b.holdExpiresAt) > now;
        return live ? (
          <Banner
            tone="warn"
            title={`${formatStayShort(b.checkIn, b.checkOut)} is held for you.`}
            action={
              <Button asChild>
                <Link href={`/checkout/${b.id}`}>Pay now</Link>
              </Button>
            }
          >
            Pay within <strong className="font-bold font-tabular">{countdown(b.holdExpiresAt!, now)}</strong> or the dates go back on sale.
          </Banner>
        ) : (
          <Banner
            tone="danger"
            icon={false}
            title="This hold has expired."
            action={
              <Button asChild variant="danger-outline">
                <Link href={listingHref(b)}>Check the dates again</Link>
              </Button>
            }
          >
            The dates are back on sale and you haven’t been charged.
          </Banner>
        );
      }
      case 'requested': {
        const left = b.requestExpiresAt ? hoursLeft(b.requestExpiresAt, now) : null;
        if (b.offer) return <OfferBanner booking={b} offer={b.offer} left={left} />;
        return (
          <Banner tone="info" title="Request sent.">
            {left ? `${host} has ${left} to respond.` : `Waiting for ${host}.`} You haven’t been charged. If {host} accepts, you’ll
            have {payWindowLabel(b)} to pay.
          </Banner>
        );
      }
      case 'rejected':
        return (
          <Banner
            tone="info"
            title={`${host} can’t host these dates.`}
            action={
              <Button asChild variant="outline">
                <Link href="/search">Find similar rooms</Link>
              </Button>
            }
          >
            You weren’t charged.
          </Banner>
        );
      case 'expired':
        return (
          <Banner
            tone="info"
            title={b.holdExpiresAt ? 'The payment hold ran out.' : b.offer ? 'The special offer ran out.' : `${host} didn’t respond in time.`}
            action={
              <Button asChild variant="outline">
                <Link href={listingHref(b)}>Check the dates again</Link>
              </Button>
            }
          >
            You weren’t charged.
          </Banner>
        );
      default:
        return null;
    }
  })();
  return banner ? <div className="mb-6">{banner}</div> : null;
}

/** The host's lower price (design C6). The dates aren't held until the guest accepts. */
function OfferBanner({ booking: b, offer, left }: { booking: BookingDto; offer: BookingOfferDto; left: string | null }) {
  const router = useRouter();
  const accept = useAcceptOffer(b.id);
  const host = b.host.firstName;

  async function onAccept() {
    try {
      await accept.mutateAsync({ nightsTotal: offer.nightsTotal });
      router.push(`/checkout/${b.id}`);
    } catch (err) {
      const taken = err instanceof ApiError && err.code === ERROR_CODES.datesUnavailable;
      toast.error(taken ? 'Someone else just booked these dates, so the offer can’t be accepted.' : errorMessage(err));
    }
  }

  return (
    <Banner
      tone="success"
      title={`${host} offers you a lower price: ${formatTHB(offer.total)} instead of ${formatTHB(b.pricing.total)}.`}
      action={
        left && (
          <Button loading={accept.isPending || accept.isSuccess} onClick={onAccept}>
            Accept offer
          </Button>
        )
      }
    >
      {left ? `You have ${left} to accept.` : 'This offer has run out.'} The dates aren’t held yet, so someone else can still book them. Once
      you accept, you have {payWindowLabel(b)} to pay.
    </Banner>
  );
}

function GettingIn({ booking: b }: { booking: BookingDto }) {
  const u = b.unlocked;
  const host = b.host.firstName;
  return (
    <section aria-labelledby="getting-in-title" className="flex flex-col gap-3.5 rounded-panel bg-canvas p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="getting-in-title" className="m-0 font-display text-lg font-medium">
          Getting in
        </h2>
        {u ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-hover">
            <Check aria-hidden className="size-3.5" strokeWidth={2.6} />
            Unlocked when you paid
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted">
            <Lock aria-hidden className="size-3.5" />
            Unlocked when you pay
          </span>
        )}
      </div>
      {u ? (
        <>
          <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2">
            <div>
              <dt className="font-semibold">Address</dt>
              <dd className="m-0 mt-0.5 text-ink-2">{u.address}</dd>
            </div>
            <div>
              <dt className="font-semibold">Keycard code</dt>
              <dd className="m-0 mt-0.5 text-ink-2">
                From {host} on {formatDay(b.checkIn)}, around {hoursBefore(u.checkInFrom, 4)}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Check-in</dt>
              <dd className="m-0 mt-0.5 text-ink-2">From {u.checkInFrom}</dd>
            </div>
            <div>
              <dt className="font-semibold">Check-out</dt>
              <dd className="m-0 mt-0.5 text-ink-2">By {u.checkOutBy}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-2">
            {u.location && (
              <Button asChild variant="outline-dark">
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${u.location.lat},${u.location.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Get directions
                </a>
              </Button>
            )}
            <Button variant="outline" className="font-medium" onClick={() => downloadIcs(b)}>
              Add to calendar
            </Button>
          </div>
        </>
      ) : (
        <p className="m-0 text-ink-2">
          The exact address and check-in details appear here once your payment is confirmed.
        </p>
      )}
    </section>
  );
}

function Receipt({ booking: b }: { booking: BookingDto }) {
  const p = b.payment;
  const paid = !!p?.paidAt;
  return (
    <aside aria-label="Receipt" className="min-w-0 flex-[1_1_320px]">
      <div className="flex flex-col gap-3.5 rounded-sheet border border-line-card p-5">
        <div className="relative h-[150px] overflow-hidden rounded-button">
          <ListingImage src={b.listing.coverPhotoUrl} alt="" sizes="360px" tint={tintFor(b.listing.id)} label="" />
        </div>
        <h2 className="m-0 font-display text-lg font-medium">Receipt</h2>
        <BookingPriceLines
          booking={b}
          totalLabel={paid ? 'Paid' : 'Total'}
          monthlyTotalLabel={paid ? 'Paid' : 'Due when accepted'}
          extra={
            b.refundAmount ? (
              <PriceRow label="Refunded" value={formatTHB(-b.refundAmount)} />
            ) : b.offer && b.status === 'requested' ? (
              <PriceRow label={`With ${b.host.firstName}’s offer`} value={formatTHB(b.offer.total)} strong className="text-brand-hover" />
            ) : undefined
          }
        />
        <p className="m-0 text-sm text-muted">
          {paid ? `${paidWith(p)} · ${formatMoment(p.paidAt!)}` : 'Not charged yet. Price locked when you reserved.'}
        </p>
        {paid && (
          <ReceiptButton bookingId={b.id} seq={1} className="font-medium">
            Download receipt (PDF)
          </ReceiptButton>
        )}
      </div>
    </aside>
  );
}

/** All-day calendar event for the stay (check-out day included), as an .ics download. */
function downloadIcs(b: BookingDto) {
  const esc = (s: string) => s.replace(/[\\,;]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');
  const day = (d: string) => d.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hongwang//Trips//EN',
    'BEGIN:VEVENT',
    `UID:${b.id}@hongwang`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${day(b.checkIn)}`,
    `DTEND;VALUE=DATE:${day(addDays(b.checkOut, 1))}`,
    `SUMMARY:${esc(`Stay: ${b.listing.title}`)}`,
    ...(b.unlocked ? [`LOCATION:${esc(b.unlocked.address)}`] : []),
    `DESCRIPTION:${esc(
      `Booking ${b.ref}. Check-in from ${b.unlocked?.checkInFrom ?? '-'}, check-out by ${b.unlocked?.checkOutBy ?? '-'}.`,
    )}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${b.ref}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
