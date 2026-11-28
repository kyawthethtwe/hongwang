import type { BookingStatus, IsoDate, MessageDto, ThreadDto } from '@hongwang/shared';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx } from '../../database/database.module';
import { bookings } from '../../database/schema';

/** Timestamp as ISO (raw queries return Postgres text). */
const isoTs = (column: string) => sql.raw(`to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);

/** A threadsQuery row; times are ISO strings. */
export interface ThreadRow extends Record<string, unknown> {
  id: string;
  listing_id: string;
  guest_id: string;
  host_id: string;
  created_at: string;
  guest_last_read_at: string | null;
  host_last_read_at: string | null;
  reported_by_id: string | null;
  title: string;
  area: string;
  photo_url: string | null;
  other_id: string;
  other_first_name: string;
  other_last_name: string;
  other_avatar_url: string | null;
  other_deleted_at: Date | null;
  booking_id: string | null;
  booking_ref: string | null;
  booking_status: BookingStatus | null;
  booking_check_in: string | null;
  booking_check_out: string | null;
  booking_guests: number | null;
  booking_confirmed_at: string | null;
  unlocked: boolean;
  last_body: string | null;
  last_body_masked: string | null;
  last_sender_id: string | null;
  last_created_at: string | null;
  unread: number;
}

/** The viewer's threads (or one by `threadId`), newest first; empty ones load by id only. */
export function threadsQuery(viewerId: string, opts: { threadId?: string; limit?: number } = {}): SQL {
  const filter = opts.threadId ? sql`t.id = ${opts.threadId}` : sql`t.last_message_at IS NOT NULL`;
  return sql`
    SELECT t.id, t.listing_id, t.guest_id, t.host_id, ${isoTs('t.created_at')} AS created_at,
           ${isoTs('t.guest_last_read_at')} AS guest_last_read_at, ${isoTs('t.host_last_read_at')} AS host_last_read_at,
           t.reported_by_id,
           l.title, l.area,
           (SELECT p.url FROM listing_photos p WHERE p.listing_id = l.id ORDER BY p.position LIMIT 1) AS photo_url,
           o.id AS other_id, o.first_name AS other_first_name, o.last_name AS other_last_name,
           o.avatar_url AS other_avatar_url, o.deleted_at AS other_deleted_at,
           b.id AS booking_id, b.ref AS booking_ref, b.status AS booking_status, b.check_in AS booking_check_in,
           b.check_out AS booking_check_out, b.guests AS booking_guests, ${isoTs('b.confirmed_at')} AS booking_confirmed_at,
           EXISTS (
             SELECT 1 FROM bookings ub
             WHERE ub.listing_id = t.listing_id AND ub.guest_id = t.guest_id AND ub.confirmed_at IS NOT NULL
           ) AS unlocked,
           m.body AS last_body, m.body_masked AS last_body_masked, m.sender_id AS last_sender_id,
           ${isoTs('m.created_at')} AS last_created_at,
           (
             SELECT count(*)::int FROM messages um
             WHERE um.thread_id = t.id AND um.sender_id <> ${viewerId}
               AND um.created_at > coalesce(
                 CASE WHEN t.guest_id = ${viewerId} THEN t.guest_last_read_at ELSE t.host_last_read_at END,
                 '-infinity'::timestamptz)
           ) AS unread
    FROM message_threads t
    JOIN listings l ON l.id = t.listing_id
    JOIN users o ON o.id = CASE WHEN t.guest_id = ${viewerId} THEN t.host_id ELSE t.guest_id END
    LEFT JOIN LATERAL (
      SELECT id, ref, status, check_in, check_out, guests, confirmed_at FROM bookings
      WHERE listing_id = t.listing_id AND guest_id = t.guest_id
      ORDER BY created_at DESC LIMIT 1
    ) b ON true
    LEFT JOIN LATERAL (
      SELECT body, body_masked, sender_id, created_at FROM messages
      WHERE thread_id = t.id ORDER BY created_at DESC, id DESC LIMIT 1
    ) m ON true
    WHERE (t.guest_id = ${viewerId} OR t.host_id = ${viewerId}) AND ${filter}
    ORDER BY coalesce(t.last_message_at, t.created_at) DESC
    LIMIT ${opts.limit ?? 100}`;
}

/** Threads with unread messages from the other person. */
export function unreadThreadsQuery(viewerId: string): SQL {
  return sql`
    SELECT count(*)::int AS threads FROM message_threads t
    WHERE (t.guest_id = ${viewerId} OR t.host_id = ${viewerId})
      AND EXISTS (
        SELECT 1 FROM messages m
        WHERE m.thread_id = t.id AND m.sender_id <> ${viewerId}
          AND m.created_at > coalesce(
            CASE WHEN t.guest_id = ${viewerId} THEN t.guest_last_read_at ELSE t.host_last_read_at END,
            '-infinity'::timestamptz)
      )`;
}

/** True once a booking for this listing and guest was confirmed. */
export async function contactUnlocked(db: DbOrTx, thread: { listingId: string; guestId: string }): Promise<boolean> {
  const [row] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.listingId, thread.listingId), eq(bookings.guestId, thread.guestId), sql`${bookings.confirmedAt} IS NOT NULL`))
    .limit(1);
  return !!row;
}

/** The original once unlocked, else the masked copy. */
export const visibleBody = (m: { body: string; bodyMasked: string }, unlocked: boolean) => (unlocked ? m.body : m.bodyMasked);

export function threadRowToDto(r: ThreadRow, viewerId: string): ThreadDto {
  const asGuest = r.guest_id === viewerId;
  const deleted = !!r.other_deleted_at;
  const lastInitial = r.other_last_name ? ` ${r.other_last_name[0]!.toUpperCase()}.` : '';
  return {
    id: r.id,
    viewerRole: asGuest ? 'guest' : 'host',
    listing: { id: r.listing_id, title: r.title, area: r.area, photoUrl: r.photo_url },
    other: {
      id: r.other_id,
      firstName: deleted ? 'Deleted user' : r.other_first_name,
      displayName: deleted ? 'Deleted user' : `${r.other_first_name}${lastInitial}`,
      initials: deleted ? '?' : `${r.other_first_name[0] ?? ''}${r.other_last_name[0] ?? ''}`.toUpperCase(),
      avatarUrl: deleted ? null : r.other_avatar_url,
      deleted,
    },
    booking:
      r.booking_id && r.booking_status
        ? {
            id: r.booking_id,
            ref: r.booking_ref!,
            status: r.booking_status,
            checkIn: r.booking_check_in as IsoDate,
            checkOut: r.booking_check_out as IsoDate,
            guests: r.booking_guests!,
            confirmedAt: r.booking_confirmed_at,
          }
        : null,
    contactUnlocked: r.unlocked,
    lastMessage:
      r.last_body !== null && r.last_created_at
        ? {
            body: visibleBody({ body: r.last_body, bodyMasked: r.last_body_masked ?? '' }, r.unlocked),
            mine: r.last_sender_id === viewerId,
            createdAt: r.last_created_at,
          }
        : null,
    unreadCount: r.unread,
    otherLastReadAt: asGuest ? r.host_last_read_at : r.guest_last_read_at,
    reported: r.reported_by_id === viewerId,
    createdAt: r.created_at,
  };
}

export interface MessageRow {
  id: string;
  threadId: string;
  senderId: string;
  body: string;
  bodyMasked: string;
  hasMaskedContact: boolean;
  createdAt: Date;
}

export function messageRowToDto(m: MessageRow, viewerId: string, unlocked: boolean): MessageDto {
  return {
    id: m.id,
    threadId: m.threadId,
    body: visibleBody(m, unlocked),
    mine: m.senderId === viewerId,
    masked: m.hasMaskedContact && !unlocked,
    createdAt: m.createdAt.toISOString(),
  };
}

/** Cursor: the last message's time and id. */
export const encodeCursor = (m: { createdAt: Date; id: string }) =>
  Buffer.from(`${m.createdAt.toISOString()}|${m.id}`).toString('base64url');

export function decodeCursor(cursor: string | undefined): { createdAt: Date; id: string } | null {
  if (!cursor) return null;
  const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const createdAt = new Date(at ?? '');
  if (!id || Number.isNaN(createdAt.getTime()) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return { createdAt, id };
}
