import type { ListingDetailDto } from '@hongwang/shared';
import { ChevronLeft, Star } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getPlaces } from '@/components/areas/area-data';
import { areaPath } from '@/components/areas/area-text';
import { ListingAvailability } from '@/components/listings/listing-availability';
import { AboutPlace, Amenities, BeforeYouBook, HostSummary } from '@/components/listings/listing-details';
import { ListingGallery } from '@/components/listings/listing-gallery';
import { MonthlyGlance } from '@/components/listings/monthly-glance';
import { ReserveCardSlot } from '@/components/listings/reserve-card-slot';
import { roomSummary } from '@/components/listings/room-summary';
import { SavePill } from '@/components/listings/save-button';
import { ListingReviews } from '@/components/reviews/listing-reviews';
import { ShareButton } from '@/components/listings/share-button';
import { LocationMap } from '@/components/map';
import { loadSearchParams, serializeSearch } from '@/components/search/search-params';
import { JsonLd } from '@/components/seo/json-ld';
import { serverFetch } from '@/lib/api/server';
import { pluralize } from '@/lib/format';
import { breadcrumbJsonLd, HOME, roomJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One fetch per request, shared by generateMetadata and the page. */
const getListing = cache(async (id: string) =>
  UUID.test(id) ? serverFetch<ListingDetailDto | null>(`/listings/${id}`, { nullOn404: true }) : null,
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const listing = await getListing(id);
  if (!listing) return { title: 'Room not found' };
  return pageMetadata({
    title: listing.title.includes(listing.area) ? listing.title : `${listing.title}, ${listing.area}`,
    description: roomSummary(listing),
    path: `/rooms/${listing.id}`,
    picture: listing.coverPhotoUrl ? { url: listing.coverPhotoUrl, alt: listing.title } : null,
  });
}

/** Listing detail (design A2). */
export default async function RoomPage({ params, searchParams }: Props) {
  const { id } = await params;
  const [listing, search, places] = await Promise.all([getListing(id), loadSearchParams(searchParams), getPlaces().catch(() => [])]);
  if (!listing) notFound();

  const backHref = `/search${serializeSearch(search)}`;
  const [area, ...city] = [listing.area, listing.district, listing.province].filter((v, i, a) => v && a.indexOf(v) === i);
  const where = [area, ...city].join(', ');
  const place = places.find((p) => p.name === listing.area);

  return (
    <div className="mx-auto box-border max-w-[1200px] px-4 pt-5 pb-14 sm:px-10">
      <JsonLd data={roomJsonLd(listing)} />
      <JsonLd
        data={breadcrumbJsonLd([
          HOME,
          ...(place ? [{ name: `Rooms in ${place.name}`, path: areaPath(place.slug) }] : []),
          { name: listing.title, path: `/rooms/${listing.id}` },
        ])}
      />
      <Link href={backHref} className="inline-flex min-h-11 items-center gap-1.5 font-medium no-underline">
        <ChevronLeft aria-hidden className="size-[18px]" />
        Back to results
      </Link>

      <div className="mt-2 mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 font-display text-[30px] leading-[1.15] font-medium tracking-[-0.01em] sm:text-4xl">{listing.title}</h1>
          <p className="m-0 flex flex-wrap items-center gap-2 text-ink-2">
            {listing.rating !== null ? (
              <>
                <span className="inline-flex items-center gap-1 font-semibold text-ink">
                  <Star aria-hidden className="size-[15px] fill-ink text-ink" />
                  {listing.rating.toFixed(2)}
                </span>
                <span aria-hidden>·</span>
                <a href="#reviews">{pluralize(listing.reviewCount, 'review')}</a>
              </>
            ) : (
              <span className="font-semibold text-ink">New</span>
            )}
            <span aria-hidden className="max-sm:hidden">
              ·
            </span>
            <span className="max-sm:w-full">
              {place ? <Link href={areaPath(place.slug)}>{area}</Link> : area}
              {city.map((c) => `, ${c}`)}
            </span>
          </p>
        </div>
        <div className="flex gap-2">
          <ShareButton />
          <SavePill id={listing.id} />
        </div>
      </div>

      <ListingGallery listingId={listing.id} title={listing.title} photos={listing.photos} />

      <div className="mt-9 flex flex-wrap items-start gap-x-14 gap-y-8">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col">
          <HostSummary listing={listing} />
          <MonthlyGlance listing={listing} />
          <AboutPlace listing={listing} />
          <Amenities listing={listing} />
          <ListingAvailability
            listingId={listing.id}
            area={listing.area}
            minNights={listing.minNights}
            maxNights={listing.maxNights}
            bookingWindowMonths={listing.bookingWindowMonths}
          />
          <BeforeYouBook listing={listing} />
          <ListingReviews listingId={listing.id} rating={listing.rating} count={listing.reviewCount} />
          <section aria-labelledby="location-title" className="pt-7">
            <h2 id="location-title" className="m-0 mb-1 font-display text-xl font-medium">
              Where you’ll be
            </h2>
            <p className="m-0 mb-4 text-muted">{where}. The exact address is shared after your booking is confirmed.</p>
            <div className="relative h-[260px] overflow-hidden rounded-panel bg-map">
              <LocationMap center={listing.location} />
            </div>
          </section>
        </div>

        <aside aria-label="Book this place" className="min-w-0 flex-[1_1_340px] lg:sticky lg:top-6">
          <ReserveCardSlot listing={listing} />
        </aside>
      </div>
    </div>
  );
}
