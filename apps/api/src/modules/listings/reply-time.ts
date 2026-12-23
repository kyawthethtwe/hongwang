import { REPLY_TIME_DAYS, replyTimeFrom, type ReplyTime } from '@hongwang/shared';
import { sql } from 'drizzle-orm';
import type { DbOrTx } from '../../database/database.module';

const DAY_SEC = 86_400;

// How long guests of this host usually wait: from their first unanswered message or request to the host's
// next message or answer. No answer for a day counts as two days, except to a follow-up like "Thanks!".
export async function hostReplyTime(db: DbOrTx, hostId: string, now = new Date()): Promise<ReplyTime | null> {
  const since = new Date(now.getTime() - REPLY_TIME_DAYS * DAY_SEC * 1000);
  const { rows } = await db.execute<{ waits: number; median: number | null }>(sql`
    WITH events AS (
      SELECT t.listing_id, t.guest_id, m.created_at AS at, m.sender_id = t.host_id AS answer, false AS request
      FROM message_threads t JOIN messages m ON m.thread_id = t.id
      WHERE t.host_id = ${hostId} AND t.last_message_at >= ${since}
      UNION ALL
      SELECT listing_id, guest_id, created_at, false, true
      FROM bookings
      WHERE host_id = ${hostId} AND NOT instant AND created_at >= ${since}
        AND NOT (status = 'cancelled' AND approved_at IS NULL)
      UNION ALL
      SELECT b.listing_id, b.guest_id, e.created_at, true, false
      FROM bookings b JOIN booking_events e ON e.booking_id = b.id
      WHERE b.host_id = ${hostId} AND b.created_at >= ${since} AND e.actor = 'host' AND e.from_status = 'requested'
    ),
    turns AS (
      SELECT *, count(*) FILTER (WHERE answer) OVER (PARTITION BY listing_id, guest_id ORDER BY at, answer DESC ROWS UNBOUNDED PRECEDING) AS turn
      FROM events
    ),
    waits AS (
      SELECT turn, bool_or(request) AS request, min(at) FILTER (WHERE NOT answer) AS asked,
             lead(min(at)) OVER (PARTITION BY listing_id, guest_id ORDER BY turn) AS answered
      FROM turns
      GROUP BY listing_id, guest_id, turn
    )
    SELECT count(*)::int AS waits,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY coalesce(extract(epoch FROM answered - asked), ${2 * DAY_SEC}))::float8 AS median
    FROM waits
    WHERE asked >= ${since}
      AND (answered IS NOT NULL OR (asked < ${now}::timestamptz - interval '1 day' AND (turn = 0 OR request)))`);
  const row = rows[0];
  return row ? replyTimeFrom(row.waits, row.median) : null;
}
