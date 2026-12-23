import { toScript } from '@/lib/seo/json-ld';

/** Facts for search engines; visitors never see it. `<JsonLd data={roomJsonLd(listing)} />` */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toScript(data) }} />;
}
