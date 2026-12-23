import type { Satang } from './money';

/** Smaller drops stay quiet: no email, nothing on the Saved page. */
export const PRICE_DROP_MIN_PCT = 5;

/** How much the price fell, or null when it fell by less than 5% (or didn't). */
export function priceDrop(before: Satang, now: Satang): Satang | null {
  const drop = before - now;
  return drop > 0 && drop * 100 >= before * PRICE_DROP_MIN_PCT ? drop : null;
}
