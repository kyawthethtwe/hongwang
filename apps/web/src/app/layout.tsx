import type { Metadata } from 'next';
import { Anuphan, Mitr } from 'next/font/google';
import { SITE } from '@/lib/seo/site';
import { Providers } from './providers';
import './globals.css';

// Both draw Thai and Latin together, so the sign and the page share one hand.
const anuphan = Anuphan({ subsets: ['latin', 'thai'], variable: '--font-anuphan', display: 'swap' });
const mitr = Mitr({ subsets: ['latin', 'thai'], weight: ['400', '500'], variable: '--font-mitr', display: 'swap' });

/** Pages that search engines may list add their own with `pageMetadata`. */
export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: 'Hongwang · Rooms in Bangkok', template: '%s · Hongwang' },
  description: 'Book rooms near BTS and MRT stations in Bangkok, by the night or by the month.',
  verification: { google: SITE.googleVerification },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${anuphan.variable} ${mitr.variable}`}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
