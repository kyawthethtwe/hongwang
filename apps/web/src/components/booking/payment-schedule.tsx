import { monthlyPeriods, TYPICAL_MONTH_USE, type BookingDto, type BookingMonthlyDto } from '@hongwang/shared';
import { formatDay, formatShortDay, formatTHB } from '@/lib/format';

type MonthlyBooking = Pick<BookingDto, 'checkIn' | 'checkOut' | 'pricing' | 'host'> & { monthly: BookingMonthlyDto };

/** A typical month's electricity and water at the locked rates (an estimate; bills use the meters). */
const typicalUtilities = (m: BookingMonthlyDto) => TYPICAL_MONTH_USE.kwh * m.electricityRate + TYPICAL_MONTH_USE.m3 * m.waterRate;

/** "Your payment schedule" on checkout (design E2): today, each later bill, and the deposit back. */
export function PaymentSchedule({ booking: b }: { booking: MonthlyBooking }) {
  const m = b.monthly;
  const periods = monthlyPeriods(b.checkIn, m.months);
  const utilities = typicalUtilities(m);
  const rows = [
    {
      when: 'Today',
      what: `First month (${formatShortDay(periods[0]!.start)} – ${formatShortDay(periods[0]!.end)})${m.deposit ? ` and the ${m.depositMonths}-month deposit` : ''}`,
      amount: formatTHB(b.pricing.total),
    },
    ...periods.slice(1).map((p) => ({
      when: formatDay(p.issueOn),
      what: `Rent for ${formatShortDay(p.start)} – ${formatShortDay(p.end)}, plus last month’s electricity and water`,
      amount: `about ${formatTHB(m.rent + utilities)}`,
    })),
    {
      when: formatDay(b.checkOut),
      what: m.deposit
        ? 'Move out. The last electricity and water come off the deposit; the rest is back within 7 days.'
        : 'Move out. The last electricity and water are billed after the final meter reading.',
      amount: m.deposit ? `about ${formatTHB(Math.max(0, m.deposit - utilities))} back` : `about ${formatTHB(utilities)}`,
    },
  ];

  return (
    <section aria-labelledby="schedule-title" className="flex flex-col gap-3">
      <h2 id="schedule-title" className="m-0 text-xl font-semibold">
        Your payment schedule
      </h2>
      <div className="overflow-x-auto rounded-card border border-line">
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
        Utilities are estimates from a typical month here. Your bills use the meter readings {b.host.firstName} enters, with a photo of
        each meter.
      </p>
    </section>
  );
}
