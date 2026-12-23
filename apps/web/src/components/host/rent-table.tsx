'use client';

import { rentHostPayout, type BookingDto, type RentPaymentDto } from '@hongwang/shared';
import { Badge, Banner, Skeleton } from '@/components/ui/feedback';
import { errorMessage } from '@/lib/api/client';
import { formatDay, formatTHB } from '@/lib/format';
import { useRentSchedule } from '@/lib/queries/rent';
import { bangkokDay, rentBadge, rentDetail, rentPeriod } from '@/components/booking/rent-format';

const th = 'px-4 py-2.5 font-semibold';
const td = 'px-4 py-3 align-top';

/** What the host gets for a month: its payout, or what it will be once paid. */
function youGet(m: RentPaymentDto): string {
  if (m.payout) return `${formatTHB(m.payout.amount)}${m.payout.status === 'paid' ? ' · sent' : ` · ${bangkokDay(m.payout.releaseAt)}`}`;
  if (m.status === 'due' || m.status === 'late') return formatTHB(rentHostPayout(m.amount));
  return '–';
}

/** Owner: Bookings & Payments module. Rent on a monthly reservation (design E5): each month and the host's payout. */
export function RentTable({ booking: b }: { booking: BookingDto }) {
  const query = useRentSchedule(b.id);
  const s = query.data;
  if (query.isLoading) return <Skeleton className="h-56" />;
  if (!s) return query.error ? <p className="m-0 text-danger-ink">{errorMessage(query.error, 'We couldn’t load the rent.')}</p> : null;
  const first = b.guest.firstName;
  const late = s.months.find((m) => m.status === 'late');
  const ended = s.months.find((m) => m.status === 'terminated');

  return (
    <section aria-labelledby="rent-title" className="flex flex-col gap-3.5 rounded-panel border border-line bg-surface p-5">
      <h2 id="rent-title" className="m-0 font-display text-lg font-medium">
        Rent
      </h2>
      {s.terminatedOn && ended ? (
        <Banner tone="danger" icon={false} title={`The stay ended on ${formatDay(s.terminatedOn)} for unpaid rent.`}>
          {first} didn’t pay for {rentPeriod(ended)}.
          {ended.payout ? ` You get ${formatTHB(ended.payout.amount)} for the ${ended.termination?.daysStayed ?? ''} days stayed, from the deposit.` : ''}{' '}
          The dates after {formatDay(s.terminatedOn)} are open for new bookings.
        </Banner>
      ) : late ? (
        <Banner tone="warn" title={`${first}’s rent for ${rentPeriod(late)} is late.`}>
          {late.declined ? 'Their card was declined. ' : ''}We asked them to pay by {formatDay(late.payBy)}. If they don’t, the stay ends on{' '}
          {formatDay(late.endsOn)} and you get the days stayed from the deposit.
        </Banner>
      ) : null}
      <div className="relative overflow-x-auto rounded-card border border-line">
        <table className="w-full min-w-[560px] border-collapse text-left text-[15px]">
          <thead>
            <tr className="bg-canvas text-sm text-ink-2">
              <th scope="col" className={th}>
                Period
              </th>
              <th scope="col" className={th}>
                Status
              </th>
              <th scope="col" className={`${th} text-right`}>
                Guest paid
              </th>
              <th scope="col" className={`${th} text-right`}>
                You get
              </th>
            </tr>
          </thead>
          <tbody>
            {s.months.map((m) => {
              const badge = rentBadge(m);
              const guestPaid = m.status === 'paid' ? m.amount : m.status === 'terminated' ? (m.termination?.fromDeposit ?? 0) : null;
              return (
                <tr key={m.seq} className="border-t border-line">
                  <td className={td}>
                    <span className="font-semibold">{rentPeriod(m)}</span>
                    <span className="block text-sm text-ink-2">{rentDetail(m, s, 'host')}</span>
                  </td>
                  <td className={td}>
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                  </td>
                  <td className={`${td} text-right font-tabular whitespace-nowrap`}>
                    {guestPaid === null ? '–' : `${formatTHB(guestPaid)}${m.status === 'terminated' ? ' (deposit)' : ''}`}
                  </td>
                  <td className={`${td} text-right font-tabular whitespace-nowrap`}>{youGet(m)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-sm text-muted">
        Each month’s payout is the rent less the 5% host fee, sent on the due day once {first} has paid. Electricity and water are paid
        to you directly.
      </p>
    </section>
  );
}
