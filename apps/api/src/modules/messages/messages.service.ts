import {
  ERROR_CODES,
  QUEUES,
  type MessageDto,
  type MessageNotificationJob,
  type MessagesQuery,
  type Page,
  type ReportThreadInput,
  type SendMessageInput,
  type StartThreadInput,
  type ThreadDto,
  type UnreadCountDto,
} from '@hongwang/shared';
import { maskContacts } from '@hongwang/shared/mask';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import { AbilityFactory, assertCan, sub } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor';
import { AppException, conflict, notFound } from '../../common/errors';
import { InjectDb, type Database } from '../../database/database.module';
import { bookings, listings, messages, messageThreads, users } from '../../database/schema';
import { MessageEventsService } from './message-events.service';
import {
  contactUnlocked,
  messageRowToDto,
  threadRowToDto,
  threadsQuery,
  unreadThreadsQuery,
  type ThreadRow,
} from './messages-sql';

/** Email delay, so someone reading live gets none. */
export const NOTIFY_DELAY_MS = 2 * 60_000;

/** Owner: Messages module. Contract: packages/shared/src/schemas/messages.ts. */
@Injectable()
export class MessagesService {
  private readonly logger = new Logger(MessagesService.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly events: MessageEventsService,
    @InjectQueue(QUEUES.messageNotifications) private readonly notifyQueue: Queue<MessageNotificationJob>,
  ) {}

  async list(user: AuthUser): Promise<ThreadDto[]> {
    const { rows } = await this.db.execute<ThreadRow>(threadsQuery(user.id));
    return rows.map((r) => threadRowToDto(r, user.id));
  }

  async unread(user: AuthUser): Promise<UnreadCountDto> {
    const { rows } = await this.db.execute<{ threads: number }>(unreadThreadsQuery(user.id));
    return { threads: rows[0]?.threads ?? 0 };
  }

  async get(user: AuthUser, threadId: string): Promise<ThreadDto> {
    await this.loadThread(user, threadId, 'read');
    const { rows } = await this.db.execute<ThreadRow>(threadsQuery(user.id, { threadId }));
    if (!rows[0]) throw notFound('Conversation');
    return threadRowToDto(rows[0], user.id);
  }

  /** The thread for a listing (guest) or a booking (either side), created once. */
  async start(user: AuthUser, input: StartThreadInput): Promise<ThreadDto> {
    const ability = this.abilities.for(user);
    let target: { listingId: string; guestId: string; hostId: string };
    if (input.bookingId) {
      const [b] = await this.db
        .select({ listingId: bookings.listingId, guestId: bookings.guestId, hostId: bookings.hostId, status: bookings.status })
        .from(bookings)
        .where(eq(bookings.id, input.bookingId))
        .limit(1);
      if (!b || !ability.can('read', sub('Booking', b))) throw notFound('Booking');
      target = b;
    } else {
      const [l] = await this.db
        .select({ id: listings.id, hostId: listings.hostId, status: listings.status })
        .from(listings)
        .where(and(eq(listings.id, input.listingId!), isNull(listings.deletedAt)))
        .limit(1);
      if (!l || !ability.can('read', sub('Listing', l))) throw notFound('Listing');
      if (l.hostId === user.id) throw new AppException(403, ERROR_CODES.ownListing, 'This is your own listing');
      if (!ability.can('book', sub('Listing', l))) throw notFound('Listing');
      target = { listingId: l.id, guestId: user.id, hostId: l.hostId };
    }

    await this.db.insert(messageThreads).values(target).onConflictDoNothing();
    const [thread] = await this.db
      .select({ id: messageThreads.id })
      .from(messageThreads)
      .where(and(eq(messageThreads.listingId, target.listingId), eq(messageThreads.guestId, target.guestId)))
      .limit(1);
    return this.get(user, thread!.id);
  }

  async messages(user: AuthUser, threadId: string, q: MessagesQuery): Promise<Page<MessageDto>> {
    const thread = await this.loadThread(user, threadId, 'read');
    const limit = Number(q.limit ?? 50);
    const cursor = decodeTimeCursor(q.cursor);
    const rows = await this.db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.threadId, threadId),
          cursor
            ? or(lt(messages.createdAt, cursor.at), and(eq(messages.createdAt, cursor.at), lt(messages.id, cursor.id)))
            : undefined,
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(limit + 1);
    const unlocked = await contactUnlocked(this.db, thread);
    const page = rows.slice(0, limit);
    return {
      items: page.map((m) => messageRowToDto(m, user.id, unlocked)),
      nextCursor: rows.length > limit ? encodeTimeCursor(page.at(-1)!.createdAt, page.at(-1)!.id) : null,
    };
  }

  async send(user: AuthUser, threadId: string, input: SendMessageInput, now = new Date()): Promise<MessageDto> {
    const thread = await this.loadThread(user, threadId, 'update');
    const recipientId = thread.guestId === user.id ? thread.hostId : thread.guestId;
    const [recipient] = await this.db.select({ deletedAt: users.deletedAt }).from(users).where(eq(users.id, recipientId)).limit(1);
    if (!recipient || recipient.deletedAt) throw conflict('This person deleted their account, so they can’t get messages.');

    const { text: bodyMasked, masked } = maskContacts(input.body);
    const asGuest = thread.guestId === user.id;
    const row = await this.db.transaction(async (tx) => {
      const [inserted] = await tx
        .insert(messages)
        // App time (ms precision), so cursors and read times compare exactly.
        .values({ threadId, senderId: user.id, body: input.body, bodyMasked, hasMaskedContact: masked, createdAt: now })
        .returning();
      await tx
        .update(messageThreads)
        .set(asGuest ? { lastMessageAt: now, guestLastReadAt: now } : { lastMessageAt: now, hostLastReadAt: now })
        .where(eq(messageThreads.id, threadId));
      return inserted!;
    });

    await this.events.publish([user.id, recipientId], { type: 'message', threadId });
    await this.queueNotification(threadId, recipientId, now);
    return messageRowToDto(row, user.id, await contactUnlocked(this.db, thread));
  }

  /** Marks read; tells the other side ("Seen") if anything was unread. */
  async markRead(user: AuthUser, threadId: string, now = new Date()): Promise<void> {
    const thread = await this.loadThread(user, threadId, 'read');
    const asGuest = thread.guestId === user.id;
    const readAt = asGuest ? thread.guestLastReadAt : thread.hostLastReadAt;
    const otherId = asGuest ? thread.hostId : thread.guestId;
    const [unread] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .where(
        and(
          eq(messages.threadId, threadId),
          eq(messages.senderId, otherId),
          readAt ? sql`${messages.createdAt} > ${readAt}` : undefined,
        ),
      );
    if (!unread?.n) return;
    await this.db
      .update(messageThreads)
      .set(asGuest ? { guestLastReadAt: now } : { hostLastReadAt: now })
      .where(eq(messageThreads.id, threadId));
    await this.events.publish([user.id, otherId], { type: 'read', threadId });
  }

  async report(user: AuthUser, threadId: string, input: ReportThreadInput, now = new Date()): Promise<void> {
    await this.loadThread(user, threadId, 'read');
    await this.db
      .update(messageThreads)
      .set({ reportedAt: now, reportedById: user.id, reportReason: input.reason })
      .where(eq(messageThreads.id, threadId));
    this.logger.warn({ threadId, reportedBy: user.id }, 'Conversation reported');
  }

  /** 404, not 403, for threads the caller isn't in. */
  private async loadThread(user: AuthUser, threadId: string, action: 'read' | 'update') {
    const [thread] = await this.db.select().from(messageThreads).where(eq(messageThreads.id, threadId)).limit(1);
    const ability = this.abilities.for(user);
    if (!thread || !ability.can('read', sub('Thread', thread))) throw notFound('Conversation');
    assertCan(ability, action, 'Thread', thread);
    return thread;
  }

  /** One delayed job per thread, recipient and 2-minute window. Never fails the send. */
  private async queueNotification(threadId: string, recipientId: string, now: Date) {
    const window = Math.floor(now.getTime() / NOTIFY_DELAY_MS);
    try {
      await this.notifyQueue.add(
        'notify',
        { threadId, recipientId },
        { jobId: `notify-${threadId}-${recipientId}-${window}`, delay: NOTIFY_DELAY_MS },
      );
    } catch (err) {
      this.logger.warn(`New-message email not queued: ${String(err)}`);
    }
  }
}
