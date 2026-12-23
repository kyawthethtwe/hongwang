import {
  AMENITY_LABELS,
  CANCELLATION_POLICY_INFO,
  PROPERTY_TYPE_LABELS,
  REPLY_TIME_LABELS,
  ROOM_TYPE_LABELS,
  type ListingDetailDto,
  type Amenity,
} from '@hongwang/shared';
import {
  AirVent,
  ArrowUpDown,
  CookingPot,
  Dumbbell,
  Fence,
  KeyRound,
  LampDesk,
  Refrigerator,
  ShowerHead,
  SquareParking,
  Tv,
  WashingMachine,
  WavesLadder,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import { MessageButton } from '@/components/inbox/message-button';
import { Avatar } from '@/components/ui/surfaces';
import { pluralize } from '@/lib/format';

/** Presentational sections of the listing page (design A2). Server components. */

const section = 'border-b border-line py-7';
const h2 = 'm-0 font-display text-xl font-medium';

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

export function floorLabel(floor: number | null) {
  if (floor === null) return null;
  if (floor === 0) return 'Ground floor';
  if (floor < 0) return `Basement ${Math.abs(floor)}`;
  return `${ordinal(floor)} floor`;
}

export function HostSummary({ listing }: { listing: ListingDetailDto }) {
  const { host } = listing;
  const since = new Date(host.hostingSince).getUTCFullYear();
  const meta = [host.identityVerified ? 'ID verified' : null, `Hosting since ${since}`, host.replyTime && REPLY_TIME_LABELS[host.replyTime]].filter(Boolean).join(' · ');
  return (
    <section aria-label="Host" className="flex flex-wrap items-center gap-4 border-b border-line pb-7">
      <Avatar name={host.displayName} initials={host.initials} src={host.avatarUrl} size={56} />
      <div>
        <h2 className="m-0 font-display text-xl leading-[1.3] font-medium">
          {ROOM_TYPE_LABELS[listing.roomType]} hosted by {host.firstName}
        </h2>
        <p className="m-0 mt-0.5 text-muted">{meta}</p>
      </div>
      <MessageButton target={{ listingId: listing.id }} name={host.firstName} hideFor={host.id} className="sm:ml-auto" />
    </section>
  );
}

export function AboutPlace({ listing }: { listing: ListingDetailDto }) {
  const facts = [
    [PROPERTY_TYPE_LABELS[listing.propertyType], listing.sizeSqm ? `${listing.sizeSqm} m²` : null].filter(Boolean).join(' · '),
    listing.bedrooms > 0 ? pluralize(listing.bedrooms, 'bedroom') : 'Studio',
    pluralize(listing.beds, 'bed'),
    `${listing.bathrooms} bathroom${listing.bathrooms === 1 ? '' : 's'}`,
    `Sleeps ${listing.maxGuests}`,
    floorLabel(listing.floor),
  ].filter(Boolean) as string[];
  return (
    <section aria-label="About this place" className={`${section} flex flex-col gap-[18px]`}>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {facts.map((f) => (
          <li key={f} className="rounded-field bg-canvas px-3.5 py-2 text-sm font-medium">
            {f}
          </li>
        ))}
      </ul>
      {listing.description && <p className="m-0 max-w-[64ch] whitespace-pre-line">{listing.description}</p>}
    </section>
  );
}

const AMENITY_ICONS: Record<Amenity, LucideIcon> = {
  wifi: Wifi,
  air_conditioning: AirVent,
  workspace: LampDesk,
  kitchen: CookingPot,
  washer: WashingMachine,
  pool: WavesLadder,
  gym: Dumbbell,
  parking: SquareParking,
  tv: Tv,
  balcony: Fence,
  elevator: ArrowUpDown,
  keycard_access: KeyRound,
  hot_water: ShowerHead,
  fridge: Refrigerator,
};

export function Amenities({ listing }: { listing: ListingDetailDto }) {
  if (listing.amenities.length === 0) return null;
  return (
    <section aria-labelledby="amenities-title" className={section}>
      <h2 id="amenities-title" className={`${h2} mb-4`}>
        What this place offers
      </h2>
      <ul className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-3.5 p-0 sm:grid-cols-2">
        {listing.amenities.map((a) => {
          const Icon = AMENITY_ICONS[a];
          return (
            <li key={a} className="flex items-center gap-3">
              <Icon aria-hidden className="size-[22px] shrink-0 text-brand" strokeWidth={1.8} />
              {AMENITY_LABELS[a]}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function BeforeYouBook({ listing }: { listing: ListingDetailDto }) {
  const policy = CANCELLATION_POLICY_INFO[listing.cancellationPolicy];
  const rules = listing.houseRules;
  const ruleLine = [
    rules.smoking ? 'Smoking allowed' : 'No smoking',
    rules.pets ? 'Pets allowed' : 'No pets',
    rules.events ? 'Events allowed' : 'No parties or events',
  ].join(' · ');
  return (
    <section aria-labelledby="before-title" className={section}>
      <h2 id="before-title" className={`${h2} mb-3.5`}>
        Before you book
      </h2>
      <dl className="m-0 grid grid-cols-1 gap-3.5">
        <div>
          <dt className="font-semibold">{policy.label} cancellation</dt>
          <dd className="m-0 mt-0.5 text-ink-2">{policy.summary}</dd>
        </div>
        <div>
          <dt className="font-semibold">Self check-in after {listing.checkInFrom}</dt>
          <dd className="m-0 mt-0.5 text-ink-2">
            Check out by {listing.checkOutBy}. Access details arrive once your payment clears.
          </dd>
        </div>
        <div>
          <dt className="font-semibold">The exact address stays private</dt>
          <dd className="m-0 mt-0.5 text-ink-2">
            It unlocks when your booking is confirmed. Until then, message {listing.host.firstName} through Hongwang.
          </dd>
        </div>
        <div>
          <dt className="font-semibold">House rules</dt>
          <dd className="m-0 mt-0.5 text-ink-2">
            {ruleLine}
            {rules.notes ? <span className="mt-1 block whitespace-pre-line">{rules.notes}</span> : null}
          </dd>
        </div>
      </dl>
    </section>
  );
}
