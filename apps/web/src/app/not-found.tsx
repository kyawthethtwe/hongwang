import Link from 'next/link';
import { Logo } from '@/components/layout/logo';
import { Button } from '@/components/ui/button';
import { Sign } from '@/components/ui/sign';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-sky px-4 py-10 text-center">
      <Logo />
      <div className="w-full max-w-[400px] origin-top animate-sign-swing">
        <Sign size="hero" hung front={{ th: 'ไม่พบ', en: 'Not found' }} />
      </div>
      <h1 className="m-0 font-display text-3xl font-medium">We couldn’t find that page</h1>
      <p className="m-0 text-ink-2">The room may have been unlisted, or the link is out of date.</p>
      <Button asChild>
        <Link href="/search">Explore rooms</Link>
      </Button>
    </main>
  );
}
