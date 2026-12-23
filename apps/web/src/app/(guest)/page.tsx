import type { Metadata } from 'next';
import { HomePage } from '@/components/home/home-page';
import { JsonLd } from '@/components/seo/json-ld';
import { siteJsonLd } from '@/lib/seo/json-ld';
import { pageMetadata } from '@/lib/seo/metadata';

const title = 'Hongwang: rooms in Bangkok by the night or month';

export const metadata: Metadata = {
  ...pageMetadata({
    title,
    description: 'Find a free room near a BTS or MRT station in Bangkok. Stay a night or rent by the month, and see the whole price before you book.',
    path: '/',
  }),
  title: { absolute: title },
};

export default function Home() {
  return (
    <>
      <JsonLd data={siteJsonLd()} />
      <HomePage />
    </>
  );
}
