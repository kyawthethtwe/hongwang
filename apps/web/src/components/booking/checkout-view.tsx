'use client';

import { ERROR_CODES, todayInBangkok, type BookingDto, type CheckoutPaymentMethod } from '@hongwang/shared';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { MessageButton } from '@/components/inbox/message-button';
import { Button } from '@/components/ui/button';
import { Banner, Skeleton } from '@/components/ui/feedback';
import { Checkbox, RadioCard } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { TurnsToBooked } from '@/components/ui/turning-sign';
import { ApiError, errorMessage } from '@/lib/api/client';
import { loginHref } from '@/lib/auth/next-path';
import { countdown, formatDay, formatStayShort, formatTHB } from '@/lib/format';
import { useBooking, usePaymentIntent, useSimulatePayment } from '@/lib/queries/bookings';
import { cancellationSummary, formatMoment, hoursLeft, listingHref, monthlyCancellationSummary, payWindowLabel } from './booking-format';
import { BookingSummary } from './booking-summary';
import { DemoPaymentInfo, isTestMode } from './demo-payment-info';
import { PayButton, SimulatedPayForm, StripePayForm } from './payment-forms';
import { PaymentSchedule } from './payment-schedule';
import { ProgressSteps, type StepState } from './progress-steps';
import { useNow } from './use-now';

/** No "Mobile banking" (design A3): Thai banking apps pay through PromptPay. */
const METHODS: { id: CheckoutPaymentMethod; title: string; sub: string }[] = [
  { id: 'card', title: 'Credit or debit card', sub: 'Visa, Mastercard, JCB' },
  { id: 'promptpay', title: 'PromptPay QR', sub: 'Scan with any Thai banking app' },
];

/** After this long without a webhook, say so (the page keeps polling). */
const SLOW_CONFIRM_MS = 45_000;

/**
 * Owner: Bookings & Payments module. Checkout with payment hold (design A3): live m:ss countdown,
 * pay with Stripe Elements (or the simulated test form without Stripe keys), then "Now unlocked".
 * The booking turns `confirmed` only through the webhook/simulator, so after paying the page polls.
 */
export function CheckoutView({ bookingId, returnedFromStripe = false }: { bookingId: string; returnedFromStripe?: boolean }) {
  const [confirmingSince, setConfirmingSince] = useState<number | null>(() => (returnedFromStripe ? Date.now() : null));
  const confirming = confirmingSince !== null;
  const query = useBooking(bookingId, { pollMs: confirming ? 1500 : false });
  const b = query.data;
  const now = useNow(1000);

  const paid = b?.status === 'confirmed' || b?.status === 'completed';
  const holdOver = b?.status === 'payment_hold' && (!b.holdExpiresAt || Date.parse(b.holdExpiresAt) <= now);
  useEffect(() => {
    if (paid) setConfirmingSince(null);
  }, [paid]);
  // When the countdown hits zero, ask the server what happened (the worker expires the hold).
  const { refetch } = query;
  useEffect(() => {
    if (holdOver && !confirming) void refetch();
  }, [holdOver, confirming, refetch]);
  const startConfirming = useCallback(() => setConfirmingSince((t) => t ?? Date.now()), []);
  const reloadBooking = useCallback(() => void refetch(), [refetch]);

  if (query.isLoading) return <CheckoutSkeleton />;
  if (query.error || !b) return <CheckoutError error={query.error} bookingId={bookingId} />;
  if (b.viewerRole !== 'guest') {
    return (
      <Shell>
        <h1 className="m-0 font-display text-[34px] font-medium">This checkout is for the guest</h1>
        <p className="m-0 text-ink-2">Only {b.guest.firstName} can pay for booking {b.ref}.</p>
        {b.viewerRole === 'host' && (
          <Button asChild variant="outline" className="self-start">
            <Link href={`/host/reservations/${b.id}`}>Open the reservation</Link>
          </Button>
        )}
      </Shell>
    );
  }

  const host = b.host.firstName;
  const monthly = b.monthly;
  const expired = !paid && !confirming && (b.status === 'expired' || holdOver);
  const heading = paid
    ? monthly
      ? `You’re moving in on ${formatDay(b.checkIn)}`
      : `You are going to ${b.listing.area}`
    : b.status === 'requested'
      ? `Waiting for ${host}`
      : 'Confirm and pay';
  const payStep = monthly ? 'Pay within 24 hours' : 'Pay within 15 min';
  const steps: { label: string; state: StepState }[] =
    b.status === 'requested'
      ? [
          { label: 'Request sent', state: 'done' },
          { label: `${host} accepts`, state: 'current' },
          { label: payStep, state: 'later' },
        ]
      : monthly
        ? [
            { label: `${host} accepted`, state: 'done' },
            { label: payStep, state: paid ? 'done' : 'current' },
            { label: 'Stay confirmed', state: paid ? 'done' : 'later' },
          ]
        : [
            { label: 'Dates chosen', state: 'done' },
            { label: payStep, state: paid ? 'done' : 'current' },
            { label: 'Booking confirmed', state: paid ? 'done' : 'later' },
          ];
  const today = todayInBangkok();
  const policy = (
    <div className="flex flex-col gap-1.5">
      <h2 className="m-0 text-base font-semibold">Cancellation policy</h2>
      <p className="m-0 text-ink-2">
        {b.freeCancellationUntil && monthly
          ? monthlyCancellationSummary(b.freeCancellationUntil, b.checkIn, today)
          : cancellationSummary(b.cancellationPolicy, b.freeCancellationUntil, b.checkIn, today)}
      </p>
    </div>
  );

  return (
    <div className="mx-auto box-border max-w-[1120px] px-4 pt-5 pb-14 sm:px-10">
      <Link href={listingHref(b)} className="inline-flex min-h-11 items-center gap-1.5 font-medium no-underline">
        <ChevronLeft aria-hidden className="size-[18px]" />
        Back to listing
      </Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <div>
          <h1 className="mt-0 mb-5 font-display text-[30px] leading-[1.15] font-medium sm:text-4xl">{heading}</h1>
          <ProgressSteps steps={steps} />
        </div>
        {paid && <TurnsToBooked className="mb-6" />}
      </div>

      <div className="mb-7">
        {paid ? (
          <Banner tone="success" title="Payment received. Your stay is confirmed.">
            {monthly
              ? `${formatTHB(b.pricing.total)} paid: the first month${monthly.deposit ? ` and ${host}’s ${monthly.depositMonths}-month deposit, which we hold for you` : ''}. The address and keys are on your stay page from now on.`
              : 'The address is now unlocked.'}
          </Banner>
        ) : confirming ? (
          <div role="status" className="flex items-center gap-3.5 rounded-card border border-brand-line bg-brand-soft px-5 py-4 text-brand-ink">
            <Spinner className="size-[22px] shrink-0" />
            <p className="m-0">
              <strong className="font-semibold">Confirming your payment…</strong>{' '}
              {confirmingSince !== null && now - confirmingSince > SLOW_CONFIRM_MS
                ? 'This is taking longer than usual. We’ll email you as soon as your bank confirms; you can safely leave this page.'
                : 'This page updates by itself, usually within a few seconds.'}
            </p>
          </div>
        ) : expired ? (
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
        ) : b.status === 'payment_hold' && b.holdExpiresAt && monthly ? (
          <Banner tone="warn" title={`${host} accepted your request.`}>
            Pay by {formatMoment(b.holdExpiresAt)} to keep the room. Until then nobody else can book it.
          </Banner>
        ) : b.status === 'payment_hold' && b.holdExpiresAt ? (
          <Banner tone="warn" title={`${formatStayShort(b.checkIn, b.checkOut)} is held for you.`}>
            Pay within{' '}
            <strong className="font-bold font-tabular" aria-live="off">
              {countdown(b.holdExpiresAt, now)}
            </strong>{' '}
            or the dates go back on sale to other guests.
          </Banner>
        ) : b.status === 'requested' && b.offer ? (
          <Banner tone="info" title={`${host} sent you a special offer.`}>
            {formatTHB(b.offer.total)} instead of {formatTHB(b.pricing.total)}. Open your request to accept it.
          </Banner>
        ) : b.status === 'requested' ? (
          <Banner tone="info" title="Request sent.">
            {b.requestExpiresAt && hoursLeft(b.requestExpiresAt, now)
              ? `${host} has ${hoursLeft(b.requestExpiresAt, now)} to respond.`
              : `${host} will respond soon.`}{' '}
            If they accept, we’ll email you a link and hold the dates for {payWindowLabel(b)} while you pay. You haven’t been charged.
          </Banner>
        ) : b.status === 'rejected' ? (
          <Banner tone="info" title={`${host} can’t host these dates.`}>
            You weren’t charged.
          </Banner>
        ) : (
          <Banner tone="danger" title="This booking was cancelled.">
            {b.refundAmount ? 'Your refund is on its way.' : 'You weren’t charged.'}
          </Banner>
        )}
      </div>

      <div className="flex flex-wrap items-start gap-12">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-7">
          {paid ? (
            <Unlocked booking={b} />
          ) : b.status === 'payment_hold' && !confirming ? (
            <PaySection
              booking={b}
              expired={expired}
              policy={policy}
              onSubmitted={startConfirming}
              onHoldExpired={reloadBooking}
            />
          ) : (
            <div className="flex flex-wrap gap-2.5">
              <Button asChild size="lg">
                <Link href={`/trips/${b.id}`}>{b.status === 'requested' ? 'View your request' : 'View your trip'}</Link>
              </Button>
              {(b.status === 'rejected' || b.status === 'expired' || b.status === 'cancelled') && (
                <Button asChild size="lg" variant="outline-dark">
                  <Link href="/search">Find other rooms</Link>
                </Button>
              )}
            </div>
          )}
        </div>
        <BookingSummary booking={b} />
      </div>
    </div>
  );
}

function PaySection({
  booking,
  expired,
  policy,
  onSubmitted,
  onHoldExpired,
}: {
  booking: BookingDto;
  expired: boolean;
  policy: React.ReactNode;
  onSubmitted: () => void;
  onHoldExpired: () => void;
}) {
  const [method, setMethod] = useState<CheckoutPaymentMethod>('card');
  const [agreed, setAgreed] = useState(false);
  const intent = usePaymentIntent(booking.id, method, !expired);
  const simulate = useSimulatePayment(booking.id);
  const monthly = booking.monthly;
  const host = booking.host.firstName;
  // Monthly stays need the terms ticked before paying (design E2).
  const terms = monthly ? (
    <>
      {policy}
      <label className="flex cursor-pointer items-start gap-3 text-ink-2">
        <Checkbox className="mt-0.5" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>
          I agree to the monthly stay terms: the rent is locked and due the day each month starts; unpaid rent gives me 7 days to
          pay, or the stay ends; a card I pay with is saved to pay later months on their due day (I can turn this off); 30 days’
          notice to leave early; and the deposit back within 7 days of moving out, less any damage {host} shows with photos.
        </span>
      </label>
    </>
  ) : (
    policy
  );
  const blocked = !!monthly && !agreed;
  const code = intent.error instanceof ApiError ? intent.error.code : null;

  useEffect(() => {
    if (code === ERROR_CODES.holdExpired) onHoldExpired();
    if (code === 'PAYMENT_PROCESSING') onSubmitted();
  }, [code, onHoldExpired, onSubmitted]);

  return (
    <>
      {monthly && <PaymentSchedule booking={{ ...booking, monthly }} />}
      <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
        <legend className="mb-3 p-0 font-display text-xl font-medium">Pay with</legend>
        {METHODS.map((m) => (
          <RadioCard
            key={m.id}
            name="method"
            value={m.id}
            checked={method === m.id}
            onChange={() => setMethod(m.id)}
            title={m.title}
            sub={m.sub}
            disabled={expired}
          />
        ))}
      </fieldset>

      {!expired && intent.data && isTestMode(intent.data.publishableKey) && (
        <DemoPaymentInfo method={method} simulated={intent.data.mode === 'simulated'} />
      )}

      {expired ? (
        <>
          {policy}
          <PayButton amount={booking.pricing.total} disabled />
        </>
      ) : intent.isPending ? (
        <>
          <Skeleton className="h-40" />
          {policy}
          <PayButton amount={booking.pricing.total} disabled />
        </>
      ) : intent.isError ? (
        <>
          <p role="alert" className="m-0 rounded-field bg-danger-bg px-3.5 py-2.5 text-sm font-medium text-danger-ink">
            {errorMessage(intent.error, 'We couldn’t start the payment.')}{' '}
            <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-danger-ink underline" onClick={() => void intent.refetch()}>
              Try again
            </button>
          </p>
          {policy}
          <PayButton amount={booking.pricing.total} disabled />
        </>
      ) : intent.data.mode === 'stripe' && intent.data.clientSecret && intent.data.publishableKey ? (
        <StripePayForm
          amount={booking.pricing.total}
          returnPath={`/checkout/${booking.id}`}
          method={method}
          policy={terms}
          disabled={blocked}
          clientSecret={intent.data.clientSecret}
          publishableKey={intent.data.publishableKey}
          onSubmitted={onSubmitted}
        />
      ) : (
        <SimulatedPayForm
          amount={booking.pricing.total}
          method={method}
          policy={terms}
          disabled={blocked}
          simulate={{ ...simulate, mutate: () => simulate.mutate() }}
        />
      )}
    </>
  );
}

function Unlocked({ booking: b }: { booking: BookingDto }) {
  const u = b.unlocked;
  const host = b.host.firstName;
  return (
    <section aria-label="Your booking details" className="flex flex-col gap-[18px]">
      <h2 className="m-0 font-display text-xl font-medium">Now unlocked</h2>
      <dl className="m-0 flex flex-col gap-3.5">
        <div>
          <dt className="font-semibold">Address</dt>
          <dd className="m-0 mt-0.5 text-ink-2">{u?.address ?? 'Shown in your trip'}</dd>
        </div>
        <div>
          <dt className="font-semibold">{b.monthly ? 'Move in' : 'Check-in'}</dt>
          <dd className="m-0 mt-0.5 text-ink-2">
            {formatDay(b.checkIn)}
            {u ? ` from ${u.checkInFrom}` : ''} · {b.monthly ? 'move out' : 'check-out'} {formatDay(b.checkOut)}
            {u ? ` by ${u.checkOutBy}` : ''}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2.5">
        <Button asChild size="lg">
          <Link href={`/trips/${b.id}`}>{b.monthly ? 'Go to your stay' : 'View your trip'}</Link>
        </Button>
        <MessageButton target={{ bookingId: b.id }} name={host} size="lg" variant="outline-dark" />
      </div>
    </section>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto box-border flex max-w-[1120px] flex-col gap-4 px-4 pt-10 pb-14 sm:px-10">{children}</div>;
}

function CheckoutSkeleton() {
  return (
    <div className="mx-auto box-border max-w-[1120px] px-4 pt-5 pb-14 sm:px-10" aria-busy>
      <Skeleton className="h-11 w-40" />
      <Skeleton className="mt-3 h-11 w-72" />
      <Skeleton className="mt-6 h-16 w-full" />
      <div className="mt-7 flex flex-wrap gap-12">
        <Skeleton className="h-80 min-w-0 flex-[999_1_520px]" />
        <Skeleton className="h-80 min-w-0 flex-[1_1_340px]" />
      </div>
    </div>
  );
}

function CheckoutError({ error, bookingId }: { error: unknown; bookingId: string }) {
  const status = error instanceof ApiError ? error.status : 0;
  return (
    <Shell>
      <h1 className="m-0 font-display text-[34px] font-medium">
        {status === 401 ? 'Sign in to pay' : status === 404 || status === 403 ? 'We couldn’t find this booking' : 'Something went wrong'}
      </h1>
      <p className="m-0 text-ink-2">
        {status === 401
          ? 'Your session has ended. Sign in again to finish your booking.'
          : status === 404 || status === 403
            ? 'The link may be out of date, or the booking belongs to another account.'
            : errorMessage(error)}
      </p>
      <Button asChild className="self-start">
        {status === 401 ? <Link href={loginHref(`/checkout/${bookingId}`)}>Sign in</Link> : <Link href="/trips">Go to your trips</Link>}
      </Button>
    </Shell>
  );
}
