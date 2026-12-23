import type { HostTenancyTask } from '@hongwang/shared';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { SectionTitle } from '@/components/ui/surfaces';
import { formatDay, pluralize } from '@/lib/format';
import { leftUntil } from './use-now';

const text = (t: HostTenancyTask) =>
  t.kind === 'stay_longer'
    ? `${t.guestName} wants to stay until ${formatDay(t.until!)} (${pluralize(t.months ?? 0, 'more month', 'more months')})`
    : `Check the room after ${t.guestName} and settle the deposit`;

/** Host Today: monthly stays waiting for an answer. Each one is handled on its reservation page. */
export function TenancyTasks({ tasks, now }: { tasks: HostTenancyTask[]; now: number }) {
  return (
    <section aria-labelledby="tenancy-title" className="flex flex-col gap-3.5">
      <SectionTitle id="tenancy-title">Monthly stays</SectionTitle>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {tasks.map((t) => (
          <li key={`${t.kind}-${t.bookingId}`} className="flex flex-wrap items-center gap-4 rounded-panel border border-line bg-surface px-5 py-4">
            <div className="min-w-0 flex-[1_1_260px]">
              <p className="m-0 font-semibold">{text(t)}</p>
              <p className="m-0 mt-0.5 text-sm text-ink-2">
                {t.listingTitle} · {leftUntil(t.dueAt, now)} left
              </p>
            </div>
            <Button asChild variant="dark">
              <Link href={`/host/reservations/${t.bookingId}`}>{t.kind === 'stay_longer' ? 'Answer' : 'Open'}</Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
