import { Suspense } from 'react';
import { SiteFooter, SiteHeader } from '@/components/layout/site-header';
import { HeaderSearch } from '@/components/search/header-search';

/** Guest pages: search, listing, trips, saved, account. */
export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-surface">
      <SiteHeader
        center={
          <Suspense>
            <HeaderSearch />
          </Suspense>
        }
      />
      <div className="flex-1">{children}</div>
      <SiteFooter />
    </div>
  );
}
