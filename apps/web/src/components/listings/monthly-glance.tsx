'use client';

import { MONTHLY_NOTICE_DAYS, RENT_GRACE_DAYS, RENT_NOTICE_DAYS, type ListingDetailDto } from '@hongwang/shared';
import { useQueryStates } from 'nuqs';
import { stayParsers } from '@/components/search/search-params';
import { formatTHB, pluralize } from '@/lib/format';

const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
};

/** "Monthly stay at a glance" and how paying works (design E2), shown with ?stay=monthly. */
export function MonthlyGlance({ listing }: { listing: ListingDetailDto }) {
  const [{ stay, moveIn }] = useQueryStates(stayParsers);
  const m = listing.monthly;
  if (!m || stay !== 'monthly') return null;
  const host = listing.host.firstName;
  const dueDay = moveIn ? `due on the ${ordinal(Number(moveIn.slice(8, 10)))}` : 'due the day each month starts';

  const facts: [string, string][] = [
    ['Rent', `${formatTHB(m.price)} a month`],
    ['Deposit', m.depositMonths ? `${pluralize(m.depositMonths, 'month')}, ${formatTHB(m.price * m.depositMonths)}` : 'None'],
    ['Electricity', `${formatTHB(m.electricityRate)} per kWh, paid to ${host}`],
    ['Water', `${formatTHB(m.waterRate)} per m³, paid to ${host}`],
    ['Shortest stay', pluralize(m.minMonths, 'month')],
    ['Leaving early', `${MONTHLY_NOTICE_DAYS} days’ notice`],
  ];

  return (
    <section aria-labelledby="monthly-glance-title" className="border-b border-line py-7">
      <h2 id="monthly-glance-title" className="m-0 mb-4 font-display text-xl font-medium">
        Monthly stay at a glance
      </h2>
      <dl className="m-0 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-x-6 gap-y-4">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-sm text-muted">{k}</dt>
            <dd className="m-0 font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <h3 className="m-0 mt-6 mb-2 text-base font-semibold">How paying works</h3>
      <ol className="m-0 list-decimal space-y-1.5 pl-5 text-ink-2 marker:text-muted">
        <li>When {host} accepts, you pay the first month{m.depositMonths ? ' and the deposit' : ''}.</li>
        <li>
          Each later month’s rent is {dueDay}, and we remind you {RENT_NOTICE_DAYS} days before. Paid by card, it’s charged on the
          day; or pay from the link by card or PromptPay.
        </li>
        <li>If the rent isn’t paid on the day, you have {RENT_GRACE_DAYS} days to pay, or the stay ends.</li>
        <li>Electricity and water are paid to {host} directly, at the rates above.</li>
        <li>When you move out, the deposit is back on your card within 7 days, less any damage {host} shows with photos.</li>
        <li>The rent is locked for your whole stay. No service fee on monthly stays.</li>
      </ol>
    </section>
  );
}
