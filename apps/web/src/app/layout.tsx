import type { Metadata } from 'next';
import { Anuphan, Mitr } from 'next/font/google';
import { Providers } from './providers';
import './globals.css';

// Both draw Thai and Latin together, so the sign and the page share one hand.
const anuphan = Anuphan({ subsets: ['latin', 'thai'], variable: '--font-anuphan', display: 'swap' });
const mitr = Mitr({ subsets: ['latin', 'thai'], weight: ['400', '500'], variable: '--font-mitr', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Hongwang · Rooms in Bangkok', template: '%s · Hongwang' },
  description: 'Book rooms near BTS and MRT stations in Bangkok, by the night or by the month.',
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
