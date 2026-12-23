import type { AreaDto } from '@hongwang/shared';
import Link from 'next/link';
import { formatTHB } from '@/lib/format';
import { areaPath } from './area-text';

/** Links to area pages, each with its station, rooms and cheapest night. */
export function AreaTiles({ areas }: { areas: AreaDto[] }) {
  return (
    <ul className="m-0 mt-6 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-4">
      {areas.map((a) => (
        <li key={a.slug}>
          <Link
            href={areaPath(a.slug)}
            className="group flex h-full flex-col rounded-card border-2 border-brand p-4 text-brand no-underline transition-colors duration-200 hover:bg-brand hover:text-white focus-visible:bg-brand focus-visible:text-white"
          >
            <span className="font-display text-xl leading-tight font-medium transition-colors duration-200 group-hover:text-sign group-focus-visible:text-sign">
              {a.name}
            </span>
            {a.station && <span className="text-sm">{a.station}</span>}
            <span className="mt-auto pt-3 text-[15px] font-medium">
              {a.rooms === 1 ? '1 room,' : `${a.rooms} rooms from`} {formatTHB(a.priceFrom)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
