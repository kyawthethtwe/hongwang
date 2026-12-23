import type { BookingDto } from '@hongwang/shared';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { SectionTitle } from '@/components/ui/surfaces';
import { formatStayShort, formatTHB } from '@/lib/format';
import { leftUntil } from './use-now';

/** Host Today: special offers the guest hasn't answered yet. Changed or declined on the reservation page. */
export function OpenOffers({ offers, now }: { offers: BookingDto[]; now: number }) {
  return (
    <section aria-labelledby="offers-title" className="flex flex-col gap-3.5">
      <SectionTitle id="offers-title">Offers sent</SectionTitle>
      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {offers.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center gap-4 rounded-panel border border-line bg-surface px-5 py-4">
            <div className="min-w-0 flex-[1_1_260px]">
              <p className="m-0 font-semibold">
                You offered {b.guest.firstName} {formatStayShort(b.checkIn, b.checkOut)} for {formatTHB(b.offer!.nightsTotal)}
              </p>
              <p className="m-0 mt-0.5 text-sm text-ink-2">
                {b.listing.title} · {leftUntil(b.requestExpiresAt!, now)} left to accept
              </p>
            </div>
            <Button asChild variant="outline">
              <Link href={`/host/reservations/${b.id}`}>Change or decline</Link>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
