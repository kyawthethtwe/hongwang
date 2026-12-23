import { addDays, todayInBangkok, type ListingSummaryDto, type PlaceDto, type SearchResultDto } from '@hongwang/shared';
import Link from 'next/link';
import { ListingCard } from '@/components/listings/listing-card';
import { ListingImage, tintFor } from '@/components/listings/listing-image';
import { depositLabel } from '@/components/listings/monthly-format';
import { serializeSearch } from '@/components/search/search-params';
import { Button } from '@/components/ui/button';
import { HeroSign, TurnsToBooked } from '@/components/ui/turning-sign';
import { serverFetch } from '@/lib/api/server';
import { formatTHB, pluralize } from '@/lib/format';
import { cn } from '@/lib/utils';
import { summarizeAreas, type AreaSummary } from './areas';
import { HomeSearch } from './home-search';

const wrap = 'mx-auto w-full max-w-[1440px] px-4 sm:px-10';
const h2 = 'm-0 font-display text-[26px] leading-[1.2] font-medium sm:text-[32px]';

/** A failed call hides its section; the search bar always works. */
const search = (query: Record<string, string | number>) => serverFetch<SearchResultDto>('/search', { query }).catch(() => null);

/** Home: the sign, the search bar, what's free tonight, areas, monthly stays and hosting. */
export async function HomePage() {
  const checkIn = todayInBangkok();
  const checkOut = addDays(checkIn, 1);
  const [tonight, all, monthly, places] = await Promise.all([
    search({ checkIn, checkOut, limit: 6 }),
    search({ limit: 50 }),
    search({ stay: 'monthly', limit: 3 }),
    serverFetch<PlaceDto[]>('/search/places', { query: { q: '' }, revalidate: 3600 }).catch(() => []),
  ]);
  const areas = summarizeAreas(all?.items ?? [], places).slice(0, 12);

  return (
    <main>
      <section aria-labelledby="home-title" className="bg-sky pb-12 sm:pb-16">
        <div className={wrap}>
          <div className="grid items-start gap-x-10 gap-y-4 sm:gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
            <div className="pt-6 sm:pt-8 lg:pt-20">
              <h1 id="home-title" className="m-0 font-display text-[clamp(30px,5.2vw,64px)] leading-[1.1] font-medium">
                Hongwang means there’s a room free
              </h1>
              <p className="m-0 mt-3 max-w-[34em] text-ink-2 sm:mt-4 sm:text-lg">
                It’s the sign outside buildings all over Bangkok. Here, every room carries its own, and it turns over the
                moment someone books.
              </p>
            </div>
            <div className="mx-auto w-full max-w-[250px] sm:max-w-[460px]">
              <HeroSign
                front={{ th: 'ห้องว่าง', en: tonight?.total ? `${pluralize(tonight.total, 'room')} free tonight` : 'Room free' }}
              />
            </div>
          </div>
          <div className="mt-6 sm:mt-10">
            <HomeSearch />
          </div>
        </div>
      </section>

      {!!tonight?.items.length && (
        <section aria-labelledby="tonight-title" className={`${wrap} pt-14 sm:pt-[72px]`}>
          <div className="mb-9 flex flex-wrap items-end justify-between gap-3">
            <h2 id="tonight-title" className={h2}>
              Free tonight
            </h2>
            {tonight.total > tonight.items.length && (
              <Button asChild variant="outline">
                <Link href={`/search${serializeSearch({ checkIn, checkOut })}`}>See all {tonight.total} rooms</Link>
              </Button>
            )}
          </div>
          <div className="grid gap-x-6 gap-y-11 max-sm:[&>*:nth-child(n+4)]:hidden sm:grid-cols-2 lg:grid-cols-3">
            {tonight.items.map((l) => (
              <ListingCard key={l.id} listing={l} href={`/rooms/${l.id}${serializeSearch({ checkIn, checkOut })}`} free headingLevel={3} />
            ))}
          </div>
        </section>
      )}

      {areas.length > 0 && <Areas areas={areas} />}
      {!!monthly?.items.length && <Monthly rooms={monthly.items} total={monthly.total} />}

      <section aria-labelledby="host-title" className={cn('bg-ink text-white', !monthly?.items.length && 'mt-16 sm:mt-20')}>
        <div className={`${wrap} flex flex-wrap items-center justify-between gap-x-10 gap-y-9 py-14 sm:py-16`}>
          <div className="max-w-[560px]">
            <h2 id="host-title" className={h2}>
              Have a room free? Hang your sign here
            </h2>
            <p className="m-0 mt-3 text-lg">
              List it by the night or by the month, and choose who stays. We pay you 24 hours after your guest checks in.
            </p>
            <Button asChild variant="outline" size="lg" className="mt-6 border-0">
              <Link href="/host">Start hosting</Link>
            </Button>
          </div>
          <TurnsToBooked className="h-[150px] w-[250px] sm:mr-10" />
        </div>
      </section>
    </main>
  );
}

function Areas({ areas }: { areas: AreaSummary[] }) {
  return (
    <section aria-labelledby="areas-title" className={`${wrap} pt-16 sm:pt-20`}>
      <h2 id="areas-title" className={h2}>
        Find a room by area
      </h2>
      <ul className="m-0 mt-6 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-4">
        {areas.map((a) => (
          <li key={a.slug}>
            <Link
              href={`/search${serializeSearch({ place: a.slug })}`}
              className="group flex h-full flex-col rounded-card border-2 border-brand p-4 text-brand no-underline transition-colors duration-200 hover:bg-brand hover:text-white focus-visible:bg-brand focus-visible:text-white"
            >
              <span className="font-display text-xl leading-tight font-medium transition-colors duration-200 group-hover:text-sign group-focus-visible:text-sign">
                {a.name}
              </span>
              {a.station && <span className="text-sm">{a.station}</span>}
              <span className="mt-auto pt-3 text-[15px] font-medium">
                {pluralize(a.rooms, 'room')} from {formatTHB(a.from)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Monthly({ rooms, total }: { rooms: ListingSummaryDto[]; total: number }) {
  return (
    <section aria-labelledby="monthly-title" className="mt-16 bg-canvas sm:mt-20">
      <div className={`${wrap} grid gap-x-14 gap-y-8 py-14 sm:py-[72px] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`}>
        <div>
          <h2 id="monthly-title" className={h2}>
            Stay a month or longer
          </h2>
          <p className="m-0 mt-3 max-w-[32em] text-lg text-ink-2">
            Pay the first month and the deposit to move in, then rent once a month. We hold the deposit, and you get it back
            within 7 days of moving out.
          </p>
          <Button asChild size="lg" className="mt-6">
            <Link href="/search?stay=monthly">See {pluralize(total, 'monthly stay')}</Link>
          </Button>
        </div>
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {rooms.map((l) => (
            <li key={l.id}>
              <Link
                href={`/rooms/${l.id}?stay=monthly`}
                className="flex items-center gap-4 rounded-panel bg-surface p-3 text-ink no-underline transition-shadow duration-200 hover:text-ink hover:shadow-float"
              >
                <span className="relative h-[92px] w-[116px] shrink-0 overflow-hidden rounded-field sm:w-[150px]">
                  <ListingImage src={l.coverPhotoUrl} alt="" sizes="150px" tint={tintFor(l.id)} label="" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <strong className="leading-snug font-semibold">{l.title}</strong>
                  {l.transit && (
                    <span className="text-sm text-muted">
                      {l.transit.walkMinutes} min walk to {l.transit.station}
                    </span>
                  )}
                  {l.monthly && (
                    <span className="mt-1">
                      <strong className="font-semibold">{formatTHB(l.monthly.price)}</strong> a month, {depositLabel(l.monthly.depositMonths).toLowerCase()}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
