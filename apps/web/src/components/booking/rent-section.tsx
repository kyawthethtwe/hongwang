'use client';

import { cardLabel, todayInBangkok, type BookingDto, type RentScheduleDto } from '@hongwang/shared';
import Link from 'next/link';
import { useId } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge, Banner, Skeleton } from '@/components/ui/feedback';
import { Switch } from '@/components/ui/switch';
import { errorMessage } from '@/lib/api/client';
import { formatDay, formatTHB } from '@/lib/format';
import { useRentAutopay, useRentSchedule } from '@/lib/queries/rent';
import { ReceiptButton } from './receipt-button';
import { rentBadge, rentDetail, rentPeriod } from './rent-format';

/** Owner: Bookings & Payments module. Rent on a monthly stay (design E3): the months, autopay and the deposit. */
export function RentSection({ booking: b }: { booking: BookingDto }) {
  const query = useRentSchedule(b.id);
  const s = query.data;
  if (query.isLoading) return <Skeleton className="h-64" />;
  if (!s) return query.error ? <p className="m-0 text-danger-ink">{errorMessage(query.error, 'We couldn’t load your rent.')}</p> : null;

  return (
    <section aria-labelledby="rent-title" className="flex flex-col gap-4">
      <h2 id="rent-title" className="m-0 font-display text-xl font-medium">
        Rent
      </h2>
      <RentBanner schedule={s} booking={b} />
      <ul className="m-0 flex list-none flex-col rounded-card border border-line p-0">
        {s.months.map((m) => {
          const badge = rentBadge(m);
          const payable = m.seq === s.payableSeq;
          return (
            <li key={m.seq} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-4 py-3.5 first:border-t-0">
              <div className="min-w-0 flex-[1_1_220px]">
                <p className="m-0 font-semibold">
                  Month {m.seq} · {rentPeriod(m)}
                </p>
                <p className="m-0 mt-0.5 text-sm text-ink-2">{rentDetail(m, s, 'guest')}</p>
              </div>
              <span className="font-tabular font-semibold">{formatTHB(m.amount)}</span>
              <Badge tone={badge.tone}>{badge.label}</Badge>
              {m.status === 'paid' && (
                <ReceiptButton bookingId={b.id} seq={m.seq} aria-label={`Receipt for month ${m.seq} (PDF)`}>
                  Receipt
                </ReceiptButton>
              )}
              {payable && (
                <Button asChild variant={m.status === 'late' ? 'primary' : 'outline'}>
                  <Link href={`/trips/${b.id}/rent/${m.seq}`}>Pay now</Link>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {!s.terminatedOn && b.status === 'confirmed' && <Autopay schedule={s} />}
      <p className="m-0 text-sm text-muted">Electricity and water are paid to {b.host.firstName} directly.</p>
    </section>
  );
}

function RentBanner({ schedule: s, booking: b }: { schedule: RentScheduleDto; booking: BookingDto }) {
  const today = todayInBangkok();
  if (s.terminatedOn) {
    const ended = s.months.find((m) => m.status === 'terminated');
    const t = ended?.termination;
    return (
      <Banner tone="danger" icon={false} title={`Your stay ended on ${formatDay(s.terminatedOn)}.`}>
        The rent for {ended ? rentPeriod(ended) : 'the month'} wasn’t paid.
        {t ? ` The rent for the ${t.daysStayed} days you stayed, ${formatTHB(t.fromDeposit)}, came off your deposit.` : ''}
        {t?.stillOwed ? ` ${formatTHB(t.stillOwed)} isn’t covered, and our team will be in touch.` : ' See what’s left of it under “Moving out” below.'}
      </Banner>
    );
  }
  const next = s.months.find((m) => m.seq === s.payableSeq);
  if (!next) return null;
  const pay = (
    <Button asChild variant={next.status === 'late' ? 'danger' : 'primary'}>
      <Link href={`/trips/${b.id}/rent/${next.seq}`}>Pay {formatTHB(next.amount)}</Link>
    </Button>
  );
  if (next.status === 'late') {
    return (
      <Banner tone="danger" title={next.declined ? 'Your card was declined.' : 'Your rent is late.'} action={pay}>
        Pay {formatTHB(next.amount)} by {formatDay(next.payBy)}, or your stay ends on {formatDay(next.endsOn)}.
      </Banner>
    );
  }
  if (today < next.noticeOn) return null;
  return (
    <Banner tone="warn" title={`Rent for ${rentPeriod(next)} is due ${formatDay(next.dueOn)}.`} action={s.autopay && s.card ? undefined : pay}>
      {s.autopay && s.card
        ? `We’ll charge ${formatTHB(next.amount)} to your ${cardLabel(s.card)} on the day. You can also pay now from the list below.`
        : 'Pay by card or PromptPay.'}
    </Banner>
  );
}

function Autopay({ schedule: s }: { schedule: RentScheduleDto }) {
  const id = useId();
  const autopay = useRentAutopay(s.bookingId);
  const on = s.autopay && !!s.card;
  return (
    <div className="flex items-center gap-4 rounded-card bg-canvas px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p id={id} className="m-0 font-semibold">
          Autopay
        </p>
        <p className="m-0 mt-0.5 text-sm text-ink-2">
          {s.card
            ? `${on ? 'On' : 'Off'}: ${on ? `we charge your ${cardLabel(s.card)} on each due day` : 'pay each month from the link'}.`
            : 'No card saved. Pay one month by card to charge it on later due days.'}
        </p>
      </div>
      <Switch
        aria-labelledby={id}
        checked={on}
        disabled={!s.card || autopay.isPending}
        onCheckedChange={(v) =>
          autopay.mutate(v, {
            onSuccess: () => toast.success(v ? 'Autopay is on' : 'Autopay is off'),
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      />
    </div>
  );
}
