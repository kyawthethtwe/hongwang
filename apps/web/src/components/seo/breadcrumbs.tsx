import Link from 'next/link';
import { breadcrumbJsonLd, HOME, type Crumb } from '@/lib/seo/json-ld';
import { JsonLd } from './json-ld';

/** "Home / Rooms in Ari", for visitors and search engines. `trail` ends with the page itself. */
export function Breadcrumbs({ trail }: { trail: Crumb[] }) {
  const crumbs = [HOME, ...trail];
  return (
    <nav aria-label="Breadcrumb">
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 p-0 text-[15px]">
        {crumbs.map((c, i) => (
          <li key={c.path} className="flex items-center gap-2">
            {i < crumbs.length - 1 ? (
              <>
                <Link href={c.path} className="inline-flex min-h-11 items-center font-medium no-underline hover:underline">
                  {c.name}
                </Link>
                <span aria-hidden className="text-muted">
                  /
                </span>
              </>
            ) : (
              <span aria-current="page" className="text-ink-2">
                {c.name}
              </span>
            )}
          </li>
        ))}
      </ol>
      <JsonLd data={breadcrumbJsonLd(crumbs)} />
    </nav>
  );
}
