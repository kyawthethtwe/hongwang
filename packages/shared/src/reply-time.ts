/** "Usually replies within an hour": how long guests of this host wait for an answer. */
export const REPLY_TIMES = ['hour', 'few_hours', 'day'] as const;
export type ReplyTime = (typeof REPLY_TIMES)[number];

export const REPLY_TIME_DAYS = 90;
export const REPLY_TIME_MIN_WAITS = 3;
export const REPLY_TIME_LABELS: Record<ReplyTime, string> = {
  hour: 'Usually replies within an hour',
  few_hours: 'Usually replies within a few hours',
  day: 'Usually replies within a day',
};

const HOUR = 3600;

/** From the middle wait in seconds; null with fewer than 3 waits, or when it's longer than a day. */
export function replyTimeFrom(waits: number, medianSeconds: number | null): ReplyTime | null {
  if (waits < REPLY_TIME_MIN_WAITS || medianSeconds === null) return null;
  if (medianSeconds <= HOUR) return 'hour';
  if (medianSeconds <= 6 * HOUR) return 'few_hours';
  return medianSeconds <= 24 * HOUR ? 'day' : null;
}
