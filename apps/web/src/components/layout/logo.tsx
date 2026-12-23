import Link from 'next/link';
import { cn } from '@/lib/utils';

/** The sign in small: ว่าง, "free". */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      lang="th"
      className={cn('inline-flex h-[34px] items-center rounded-small bg-brand px-2 pt-0.5 font-display text-[17px] leading-none font-medium text-sign', className)}
    >
      ว่าง
    </span>
  );
}

/** Logo sign + wordmark, optionally with the dark "Hosting" plate. */
export function Logo({ href = '/', hosting = false }: { href?: string; hosting?: boolean }) {
  return (
    <Link href={href} className="flex min-h-11 items-center gap-2.5 text-ink no-underline hover:text-ink">
      <LogoMark />
      <span className="font-display text-[22px] font-medium">Hongwang</span>
      {hosting && <span className="rounded-small bg-ink px-2 py-[3px] text-xs font-semibold text-white">Hosting</span>}
    </Link>
  );
}
