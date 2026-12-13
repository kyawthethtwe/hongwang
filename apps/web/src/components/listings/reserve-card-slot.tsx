'use client';

import type { ListingDetailDto } from '@hongwang/shared';
import { useQueryStates } from 'nuqs';
import { MonthlyReserveCard } from '@/components/booking/monthly-reserve-card';
import { ReserveCard } from '@/components/booking/reserve-card';
import { ModeSwitch } from '@/components/search/mode-switch';
import { stayParsers } from '@/components/search/search-params';

/**
 * Renders the Bookings module's <ReserveCard> with the dates and guests currently in the URL, so
 * picking dates in the availability calendar (which writes ?checkIn&checkOut) reaches the card.
 * A listing with monthly stays gets a Nightly / Monthly switch (?stay=monthly, design E2).
 */
export function ReserveCardSlot({ listing }: { listing: ListingDetailDto }) {
  const [{ checkIn, checkOut, guests, stay, moveIn, months }, setUrl] = useQueryStates(stayParsers, { history: 'replace', scroll: false });
  const monthly = listing.monthly && stay === 'monthly' ? listing.monthly : null;
  return (
    <div className="flex flex-col gap-3">
      {listing.monthly && (
        <ModeSwitch
          className="self-start"
          value={monthly ? 'monthly' : 'nightly'}
          onChange={(s) => void setUrl({ stay: s === 'monthly' ? 'monthly' : null })}
        />
      )}
      {monthly ? (
        <MonthlyReserveCard
          listing={{ ...listing, monthly }}
          initialMoveIn={moveIn ?? undefined}
          initialMonths={months ?? undefined}
          initialGuests={guests ?? undefined}
        />
      ) : (
        <ReserveCard
          listing={listing}
          initialCheckIn={checkIn ?? undefined}
          initialCheckOut={checkOut ?? undefined}
          initialGuests={guests ?? undefined}
        />
      )}
    </div>
  );
}

