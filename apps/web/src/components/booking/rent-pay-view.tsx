'use client';

import { cardLabel, ERROR_CODES, type CheckoutPaymentMethod, type RentScheduleDto } from '@hongwang/shared';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Banner, Skeleton } from '@/components/ui/feedback';
import { Checkbox, RadioCard } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, errorMessage } from '@/lib/api/client';
import { loginHref } from '@/lib/auth/next-path';
import { formatDay, formatTHB } from '@/lib/format';
import { useBooking } from '@/lib/queries/bookings';
import { useRentAutopay, useRentIntent, useRentSchedule, useSimulateRent } from '@/lib/queries/rent';
import { DemoPaymentInfo, isTestMode } from './demo-payment-info';
import { PayButton, SimulatedPayForm, StripePayForm } from './payment-forms';
import { rentPeriod } from './rent-format';

const METHODS: { id: CheckoutPaymentMethod; title: string; sub: string }[] = [
  { id: 'card', title: 'Credit or debit card', sub: 'Visa, Mastercard, JCB' },
  { id: 'promptpay', title: 'PromptPay QR', sub: 'Scan with any Thai banking app' },
];

/**
 * Owner: Bookings & Payments module. Pay one month's rent (the link in the rent emails). The month
 * turns paid only through the webhook (or the simulator), so after paying the page polls.
 */
export function RentPayView({ bookingId, seq, returnedFromStripe = false }: { bookingId: string; seq: number; returnedFromStripe?: boolean }) {
  const [confirming, setConfirming] = useState(returnedFromStripe);
  const booking = useBooking(bookingId);
  const query = useRentSchedule(bookingId, { pollMs: confirming ? 1500 : false });
  const s = query.data;
  const month = s?.months.find((m) => m.seq === seq);
  const paid = month?.status === 'paid';
  useEffect(() => {
    if (paid) setConfirming(false);
  }, [paid]);

  const back = (
    <Link href={`/trips/${bookingId}`} className="inline-flex min-h-11 items-center gap-1.5 font-medium no-underline">
      <ChevronLeft aria-hidden className="size-[18px]" />
      Your stay
    </Link>
  );

  if (query.isLoading || booking.isLoading) {
    return (
      <Shell>
        <Skeleton className="h-11 w-32" />
        <Skeleton className="h-11 w-80 max-w-full" />
        <Skeleton className="h-72" />
      </Shell>
    );
  }
  if (query.error || !s || !month || !booking.data) {
    const status = query.error instanceof ApiError ? query.error.status : 0;
    return (
      <Shell>
        {back}
        <h1 className="m-0 font-display text-[34px] font-medium">{status === 401 ? 'Sign in to pay your rent' : 'We couldn’t find this rent'}</h1>
        <p className="m-0 text-ink-2">
          {status === 401 ? 'Your session has ended.' : status === 404 || status === 403 || !month ? 'The link may be out of date.' : errorMessage(query.error)}
        </p>
        <Button asChild className="self-start">
          {status === 401 ? <Link href={loginHref(`/trips/${bookingId}/rent/${seq}`)}>Sign in</Link> : <Link href="/trips">Go to your trips</Link>}
        </Button>
      </Shell>
    );
  }

  const b = booking.data;
  const isGuest = b.viewerRole === 'guest';
  const payable = isGuest && s.payableSeq === seq && !confirming;

  return (
    <Shell>
      {back}
      <div>
        <h1 className="m-0 font-display text-[30px] leading-[1.15] font-medium tracking-[-0.01em] sm:text-4xl">Rent for {rentPeriod(month)}</h1>
        <p className="m-0 mt-1.5 text-ink-2">
          {b.listing.title} · month {seq} of {s.months.length} · {formatTHB(month.amount)}
        </p>
      </div>

      {paid ? (
        <Banner
          tone="success"
          title="Rent paid."
          action={
            <Button asChild variant="outline">
              <Link href={`/trips/${bookingId}`}>Back to your stay</Link>
            </Button>
          }
        >
          {formatTHB(month.amount)} for {rentPeriod(month)}. The receipt is in your email.
        </Banner>
      ) : confirming ? (
        <div role="status" className="flex items-center gap-3.5 rounded-card border border-brand-line bg-brand-soft px-5 py-4 text-brand-ink">
          <Spinner className="size-[22px] shrink-0" />
          <p className="m-0">
            <strong className="font-semibold">Confirming your payment…</strong> This page updates by itself, usually within a few seconds.
          </p>
        </div>
      ) : month.status === 'late' ? (
        <Banner tone="danger" title={month.declined ? 'Your card was declined.' : 'This rent is late.'}>
          Pay by {formatDay(month.payBy)}, or your stay ends on {formatDay(month.endsOn)}.
        </Banner>
      ) : month.status === 'due' && s.payableSeq !== seq ? (
        <Banner tone="info" title="Pay the earlier month first.">
          Months are paid in order.
        </Banner>
      ) : month.status === 'terminated' || month.status === 'void' || s.terminatedOn ? (
        <Banner tone="danger" icon={false} title="This stay has ended.">
          There’s no rent to pay for this month.
        </Banner>
      ) : !isGuest ? (
        <Banner tone="info">Only {b.guest.firstName} can pay the rent.</Banner>
      ) : (
        <Banner tone="info" title={`Due ${formatDay(month.dueOn)}.`}>
          {s.autopay && s.card ? `Autopay charges your ${cardLabel(s.card)} that day, or pay now.` : 'Pay by card or PromptPay.'}
        </Banner>
      )}

      {payable && <PayRent schedule={s} seq={seq} amount={month.amount} onSubmitted={() => setConfirming(true)} />}
    </Shell>
  );
}

function PayRent({ schedule: s, seq, amount, onSubmitted }: { schedule: RentScheduleDto; seq: number; amount: number; onSubmitted: () => void }) {
  const [method, setMethod] = useState<CheckoutPaymentMethod>('card');
  const [saveCard, setSaveCard] = useState(true);
  const intent = useRentIntent(s.bookingId, seq, method, true);
  const simulate = useSimulateRent(s.bookingId, seq);
  const autopay = useRentAutopay(s.bookingId);
  const code = intent.error instanceof ApiError ? intent.error.code : null;
  useEffect(() => {
    if (code === 'PAYMENT_PROCESSING') onSubmitted();
  }, [code, onSubmitted]);

  // A card paid here is saved; the box sets whether later months use it.
  const autopayChoice =
    method === 'card' ? (
      <label className="flex cursor-pointer items-start gap-3 text-ink-2">
        <Checkbox className="mt-0.5" checked={saveCard} onChange={(e) => setSaveCard(e.target.checked)} />
        <span>Pay future months with this card on the due day</span>
      </label>
    ) : null;
  const applyChoice = () => {
    if (method === 'card' && saveCard !== s.autopay) autopay.mutate(saveCard);
  };

  return (
    <div className="flex flex-col gap-6">
      <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
        <legend className="mb-3 p-0 font-display text-xl font-medium">Pay with</legend>
        {METHODS.map((m) => (
          <RadioCard key={m.id} name="method" value={m.id} checked={method === m.id} onChange={() => setMethod(m.id)} title={m.title} sub={m.sub} />
        ))}
      </fieldset>

      {intent.data && isTestMode(intent.data.publishableKey) && <DemoPaymentInfo method={method} simulated={intent.data.mode === 'simulated'} />}

      {intent.isPending ? (
        <>
          <Skeleton className="h-40" />
          <PayButton amount={amount} disabled />
        </>
      ) : intent.isError ? (
        <>
          <p role="alert" className="m-0 rounded-field bg-danger-bg px-3.5 py-2.5 text-sm font-medium text-danger-ink">
            {code === ERROR_CODES.rentNotPayable ? errorMessage(intent.error) : errorMessage(intent.error, 'We couldn’t start the payment.')}{' '}
            <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-danger-ink underline" onClick={() => void intent.refetch()}>
              Try again
            </button>
          </p>
          <PayButton amount={amount} disabled />
        </>
      ) : intent.data.mode === 'stripe' && intent.data.clientSecret && intent.data.publishableKey ? (
        <StripePayForm
          amount={amount}
          method={method}
          policy={autopayChoice}
          clientSecret={intent.data.clientSecret}
          publishableKey={intent.data.publishableKey}
          returnPath={`/trips/${s.bookingId}/rent/${seq}`}
          onSubmitted={() => {
            applyChoice();
            onSubmitted();
          }}
        />
      ) : (
        <SimulatedPayForm
          amount={amount}
          method={method}
          policy={autopayChoice}
          simulate={{ ...simulate, mutate: () => simulate.mutate(undefined, { onSuccess: applyChoice }) }}
        />
      )}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto box-border flex max-w-[640px] flex-col gap-6 px-4 pt-5 pb-14 sm:px-10">{children}</main>;
}
