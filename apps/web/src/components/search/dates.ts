import type { IsoDate } from '@hongwang/shared';

/** '2026-01-31' + 1 -> '2026-02-28' (clamped). */
export { addMonths as addMonthsIso } from '@hongwang/shared';

/** First day of the month of `d`. */
export const monthStartIso = (d: IsoDate): IsoDate => `${d.slice(0, 7)}-01`;

/** 'Sat, Dec 12 – Tue, Dec 15, 2026' */
export function formatStayLong(checkIn: IsoDate, checkOut: IsoDate, formatDay: (d: IsoDate) => string) {
  return `${formatDay(checkIn)} – ${formatDay(checkOut)}, ${checkOut.slice(0, 4)}`;
}
