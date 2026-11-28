import { z } from 'zod';
import type { IsoDate } from '../dates';
import type { BookingStatus } from '../enums';

/**
 * Inbox contract (design B3). Owner: Messages module.
 * One thread per listing and guest; guest and host only (CASL 'Thread').
 *
 *   GET  /threads                      -                   -> ThreadDto[]        (newest activity first, up to 100)
 *   GET  /threads/unread               -                   -> UnreadCountDto
 *   POST /threads                      StartThreadInput    -> ThreadDto          (existing thread or a new one)
 *   GET  /threads/:id                  -                   -> ThreadDto
 *   GET  /threads/:id/messages         MessagesQuery       -> Page<MessageDto>   (newest first)
 *   POST /threads/:id/messages         SendMessageInput    -> MessageDto
 *   POST /threads/:id/read             -                   -> 204
 *   POST /threads/:id/report           ReportThreadInput   -> 204
 *   GET  /threads/events               -                   -> text/event-stream  (InboxEvent, see below)
 *
 * Contact details read '[hidden]' for both sides until a booking is confirmed.
 * Errors: 403 OWN_LISTING, 404 NOT_FOUND, 409 (recipient deleted), 429 RATE_LIMITED.
 */

export const startThreadInputSchema = z
  .object({ listingId: z.uuid().optional(), bookingId: z.uuid().optional() })
  .refine((v) => !!v.listingId !== !!v.bookingId, { message: 'Send a listingId or a bookingId', path: ['listingId'] });
export type StartThreadInput = z.infer<typeof startThreadInputSchema>;

export const MESSAGE_MAX_LENGTH = 2000;
export const sendMessageInputSchema = z.object({
  body: z.string().trim().min(1, 'Write a message').max(MESSAGE_MAX_LENGTH),
});
export type SendMessageInput = z.infer<typeof sendMessageInputSchema>;

export const messagesQuerySchema = z.object({
  /** The `nextCursor` of the previous page. */
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type MessagesQuery = z.input<typeof messagesQuerySchema>;

export const reportThreadInputSchema = z.object({
  reason: z.string().trim().min(1, 'Tell us what happened').max(500),
});
export type ReportThreadInput = z.infer<typeof reportThreadInputSchema>;

export interface ThreadParticipantDto {
  id: string;
  firstName: string;
  /** "Ploy K." */
  displayName: string;
  initials: string;
  avatarUrl: string | null;
  /** The account was deleted; shown as "Deleted user". */
  deleted: boolean;
}

/** Their latest booking for this listing. */
export interface ThreadBookingDto {
  id: string;
  ref: string;
  status: BookingStatus;
  checkIn: IsoDate;
  checkOut: IsoDate;
  guests: number;
  confirmedAt: string | null;
}

export interface ThreadDto {
  id: string;
  viewerRole: 'guest' | 'host';
  listing: { id: string; title: string; area: string; photoUrl: string | null };
  /** The other person in the thread. */
  other: ThreadParticipantDto;
  booking: ThreadBookingDto | null;
  /** A booking was confirmed, so messages show unmasked. */
  contactUnlocked: boolean;
  lastMessage: { body: string; mine: boolean; createdAt: string } | null;
  /** Messages from the other person the viewer hasn't read. */
  unreadCount: number;
  /** When the other person last read the thread ("Seen"), or null. */
  otherLastReadAt: string | null;
  /** The viewer reported this thread. */
  reported: boolean;
  createdAt: string;
}

export interface MessageDto {
  id: string;
  threadId: string;
  /** As the viewer may see it ('[hidden]' while masked). */
  body: string;
  mine: boolean;
  /** Something in this message is hidden right now. */
  masked: boolean;
  createdAt: string;
}

export interface UnreadCountDto {
  /** Threads with at least one unread message. */
  threads: number;
}

/** SSE on GET /threads/events: ids only (the client refetches), plus a `ping` every 25 s. */
export const INBOX_EVENT_TYPES = ['message', 'read'] as const;
export type InboxEventType = (typeof INBOX_EVENT_TYPES)[number];
export interface InboxEvent {
  type: InboxEventType;
  threadId: string;
}
