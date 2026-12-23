import { DATA_EXPORT_KEEP_DAYS, IDENTITY_RETENTION_DAYS } from '@hongwang/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '@/components/legal/legal-page';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = pageMetadata({
  title: 'Privacy',
  description: 'What Hongwang keeps about you, who sees it, and how to download or delete it.',
  path: '/privacy',
});

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy policy"
      updated="23 December 2026"
      intro="Hongwang is a portfolio project, so please don’t give it anything sensitive. This is what the app keeps, who sees it, and how you remove it."
    >
      <LegalSection
        title="What we keep"
        points={[
          'Your name, email, photo and the short text about you.',
          'Your bookings, messages, reviews, saved rooms and receipts.',
          `If you host: your ID photos, deleted ${IDENTITY_RETENTION_DAYS} days after they’re checked, and the bank account for payouts.`,
          'Your card number never reaches us. Stripe handles it, in test mode, and gives us only the brand and the last four digits.',
        ]}
      />
      <LegalSection
        title="Who sees it"
        points={[
          'Anyone can see your first name, photo, the text about you and your reviews.',
          'The guest and the host of a booking see each other’s names and messages. A guest sees the full address only once the booking is confirmed.',
          'Our team can see bookings, reports and ID checks, to help and to keep people safe.',
          'Stripe processes payments, Google signs you in if you choose it, and OpenFreeMap serves the map. We don’t sell anything about you, and there are no ads.',
        ]}
      />
      <LegalSection
        title="Cookies"
        points={['Only the ones that keep you signed in. We don’t use tracking or advertising cookies, so there’s no banner to click away.']}
      />
      <LegalSection
        title="Your choices"
        points={[
          <>
            Change your details, or choose which emails you get, in your <Link href="/account">account</Link>.
          </>,
          `Download a copy of your data there too. The file stays ready for ${DATA_EXPORT_KEEP_DAYS} days, then it’s deleted.`,
          'Delete your account there. That removes your email, password, photo, bank account and listings. Past bookings, messages, reviews and receipts stay, because the other person needs them too.',
        ]}
      />
    </LegalPage>
  );
}
