import { monthlyPeriods, type BookingDto, type BookingMonthlyDto } from '@hongwang/shared';
import { formatDay, formatShortDay, formatTHB } from '@/lib/format';

type MonthlyBooking = Pick<BookingDto, 'checkIn' | 'checkOut' | 'pricing' | 'host'> & { monthly: BookingMonthlyDto };

/** "Your payment schedule" on checkout (design E2): today, each later month's rent, and the deposit back. */
export function PaymentSchedule({ booking: b }: { booking: MonthlyBooking }) {
  const m = b.monthly;
  const host = b.host.firstName;
  const periods = monthlyPeriods(b.checkIn, m.months);
  const rows = [
    {
      when: 'Today',
      what: `First month (${formatShortDay(periods[0]!.start)} – ${formatShortDay(periods[0]!.end)})${m.deposit ? ` and the ${m.depositMonths}-month deposit` : ''}`,
      amount: formatTHB(b.pricing.total),
    },
    ...periods.slice(1).map((p) => ({
      when: formatDay(p.dueOn),
      what: `Rent for ${formatShortDay(p.start)} – ${formatShortDay(p.end)}, charged to your card on the day (or pay from the link)`,
      amount: formatTHB(m.rent),
    })),
    {
      when: formatDay(b.checkOut),
      what: m.deposit ? `Move out. The deposit is back within 7 days, less any damage ${host} shows with photos.` : 'Move out.',
      amount: m.deposit ? `${formatTHB(m.deposit)} back` : '–',
    },
  ];

  return (
    <section aria-labelledby="schedule-title" className="flex flex-col gap-3">
      <h2 id="schedule-title" className="m-0 font-display text-xl font-medium">
        Your payment schedule
      </h2>
      <div className="relative overflow-x-auto rounded-card border border-line">
        <table className="w-full min-w-[480px] border-collapse text-left text-[15px]">
          <thead>
            <tr className="bg-canvas text-sm text-ink-2">
              <th scope="col" className="px-4 py-2.5 font-semibold">
                When
              </th>
              <th scope="col" className="px-4 py-2.5 font-semibold">
                What
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-line align-top">
                <td className="px-4 py-3 font-semibold whitespace-nowrap">{r.when}</td>
                <td className="px-4 py-3 text-ink-2">{r.what}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap font-tabular">{r.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-sm text-muted">
        We remind you 7 days before each month. Electricity and water are paid to {host} directly, at {formatTHB(m.electricityRate)}{' '}
        per kWh and {formatTHB(m.waterRate)} per m³.
      </p>
    </section>
  );
}
