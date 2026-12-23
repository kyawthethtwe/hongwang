import { addDays, todayInBangkok, type ListingSummaryDto, type SearchResultDto } from '@hongwang/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getAreas, getPlaces } from '@/components/areas/area-data';
import { areaHeading, areaPath, areaSummary, byDistance } from '@/components/areas/area-text';
import { AreaTiles } from '@/components/areas/area-tiles';
import { ListingCard } from '@/components/listings/listing-card';
import { serializeSearch } from '@/components/search/search-params';
import { Breadcrumbs } from '@/components/seo/breadcrumbs';
import { JsonLd } from '@/components/seo/json-ld';
import { Button } from '@/components/ui/button';
import { Sign } from '@/components/ui/sign';
import { serverFetch } from '@/lib/api/server';
import { pluralize } from '@/lib/format';
import { roomListJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = { params: Promise<{ area: string }> };

const wrap = 'mx-auto w-full max-w-[1440px] px-4 sm:px-10';
const h2 = 'm-0 font-display text-[26px] leading-[1.2] font-medium sm:text-[32px]';

const load = cache(async (slug: string) => {
  const [places, areas] = await Promise.all([getPlaces(), getAreas()]);
  const place = places.find((p) => p.slug === slug);
  if (!place) notFound();
  const checkIn = todayInBangkok();
  const find = (dates = {}) => serverFetch<SearchResultDto>('/search', { query: { place: slug, limit: 50, ...dates } });
  const [{ items }, tonight] = await Promise.all([find(), find({ checkIn, checkOut: addDays(checkIn, 1) }).catch(() => null)]);
  return {
    place,
    free: tonight && new Set(tonight.items.map((l) => l.id)),
    area: areas.find((a) => a.slug === slug) ?? null,
    others: byDistance(place, areas),
    rooms: items.filter((l) => l.area === place.name),
    closeBy: items.filter((l) => l.area !== place.name),
  };
});

const noRooms = (name: string) => `No rooms in ${name} right now. These are the closest ones we have.`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { place, area, rooms } = await load((await params).area);
  const cover = rooms.find((r) => r.coverPhotoUrl);
  return pageMetadata({
    title: areaHeading(place),
    description: area ? areaSummary(area) : noRooms(place.name),
    path: areaPath(place.slug),
    picture: cover && { url: cover.coverPhotoUrl!, alt: cover.title },
    // An empty page isn't worth finding; it is listed again when a room opens there.
    listed: !!area,
  });
}

/** Rooms in one neighbourhood, for people who search for the area or its station. */
export default async function AreaPage({ params }: Props) {
  const { place, area, others, rooms, closeBy, free } = await load((await params).area);
  const heading = areaHeading(place);
  const freeHere = rooms.filter((r) => free?.has(r.id)).length;

  return (
    <main className="pb-16 sm:pb-20">
      <div className="bg-sky">
        <div className={`${wrap} flex justify-between gap-x-10`}>
          <div className="min-w-0 pt-3 pb-9 sm:pt-5 sm:pb-12">
            <Breadcrumbs trail={[{ name: `Rooms in ${place.name}`, path: areaPath(place.slug) }]} />
            <h1 className="m-0 mt-3 max-w-[18em] font-display text-[clamp(30px,4vw,52px)] leading-[1.12] font-medium sm:mt-5">{heading}</h1>
            <p className="m-0 mt-3 max-w-[38em] text-ink-2 sm:mt-4 sm:text-lg">{area ? areaSummary(area) : noRooms(place.name)}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild size="lg">
                {area ? (
                  <Link href={`/search${serializeSearch({ place: place.slug })}`}>Choose your dates</Link>
                ) : (
                  <Link href="/search">Search all of Bangkok</Link>
                )}
              </Button>
              {area?.monthly && (
                <Button asChild size="lg" variant="outline">
                  <Link href={`/search${serializeSearch({ place: place.slug, stay: 'monthly' })}`}>See monthly stays</Link>
                </Button>
              )}
            </div>
          </div>
          {freeHere > 0 && (
            <div className="hidden w-full max-w-[400px] shrink-0 origin-top animate-sign-swing self-start pb-10 lg:block">
              <Sign
                size="hero"
                hung
                front={{ th: 'ห้องว่าง', en: `${pluralize(freeHere, 'room')} free tonight` }}
                className="sm:h-[236px]"
              />
            </div>
          )}
        </div>
      </div>

      {rooms.length > 0 && (
        <section aria-label={`Rooms in ${place.name}`} className={`${wrap} pt-10 sm:pt-14`}>
          <Rooms rooms={rooms} free={free} first />
          <JsonLd data={roomListJsonLd(heading, rooms)} />
        </section>
      )}
      {closeBy.length > 0 && (
        <section aria-labelledby="close-by-title" className={`${wrap} pt-14 sm:pt-[72px]`}>
          <h2 id="close-by-title" className={`${h2} mb-7`}>
            {rooms.length > 0 ? 'A little further away' : `Close to ${place.name}`}
          </h2>
          <Rooms rooms={closeBy.slice(0, 3)} free={free} />
        </section>
      )}
      {others.length > 0 && (
        <section aria-labelledby="others-title" className={`${wrap} pt-14 sm:pt-[72px]`}>
          <h2 id="others-title" className={h2}>
            Other areas, nearest first
          </h2>
          <AreaTiles areas={others} />
        </section>
      )}
    </main>
  );
}

/** The sign hangs on rooms that are free tonight. */
function Rooms({ rooms, free, first }: { rooms: ListingSummaryDto[]; free: Set<string> | null; first?: boolean }) {
  return (
    <div className="grid gap-x-6 gap-y-11 sm:grid-cols-2 lg:grid-cols-3">
      {rooms.map((l, i) => (
        <ListingCard key={l.id} listing={l} href={`/rooms/${l.id}`} free={free?.has(l.id) || null} priority={first && i < 3} headingLevel={3} />
      ))}
    </div>
  );
}
