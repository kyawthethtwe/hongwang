'use client';

import type { QuoteReason } from '@hongwang/shared';
import { useState } from 'react';
import { Sign } from '@/components/ui/sign';

/** What the sign says about a quote: free, booked, or nothing when another rule is in the way. */
export function signFor(reasons: QuoteReason[]): boolean | null {
  if (reasons.includes('unavailable')) return false;
  return reasons.length ? null : true;
}

/**
 * The sign on the reserve card: it turns over when the chosen nights are taken.
 * `free` is undefined while a new price loads, which keeps the side it was showing.
 */
export function StaySign({ free, className }: { free: boolean | null | undefined; className?: string }) {
  const [shown, setShown] = useState<boolean | null>(free ?? null);
  if (free !== undefined && free !== shown) setShown(free);
  if (shown === null) return null;
  return (
    <span role="status" className={className}>
      <Sign turned={!shown} className="animate-in fade-in-0 zoom-in-90 duration-300" />
    </span>
  );
}
