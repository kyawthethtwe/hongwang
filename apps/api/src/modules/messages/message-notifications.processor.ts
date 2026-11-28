import { QUEUES, type MessageNotificationJob } from '@hongwang/shared';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { listings, messages, messageThreads, users } from '../../database/schema';
import { NotificationsService } from '../notifications/notifications.service';
import { contactUnlocked, visibleBody } from './messages-sql';

/** One email per thread and recipient per window. */
export const NOTIFY_EVERY_MS = 10 * 60_000;
const PREVIEW_CHARS = 200;

export type NotifyOutcome = 'sent' | 'read' | 'already-notified' | 'deferred' | 'no-email' | 'gone';

/** Emails unread messages, unless read or already emailed; inside the window it retries later. */
@Processor(QUEUES.messageNotifications, { concurrency: 5 })
export class MessageNotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(MessageNotificationsProcessor.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly notifications: NotificationsService,
    @InjectQueue(QUEUES.messageNotifications) private readonly queue: Queue<MessageNotificationJob>,
    @Inject(ENV) private readonly env: Env,
  ) {
    super();
  }

  async process(job: Job<MessageNotificationJob>): Promise<NotifyOutcome> {
    return this.notify(job.data);
  }

  async notify({ threadId, recipientId }: MessageNotificationJob, now = new Date()): Promise<NotifyOutcome> {
    const [thread] = await this.db.select().from(messageThreads).where(eq(messageThreads.id, threadId)).limit(1);
    if (!thread || (recipientId !== thread.guestId && recipientId !== thread.hostId)) return 'gone';
    const asGuest = recipientId === thread.guestId;
    const senderId = asGuest ? thread.hostId : thread.guestId;
    const readAt = asGuest ? thread.guestLastReadAt : thread.hostLastReadAt;
    const notifiedAt = asGuest ? thread.guestNotifiedAt : thread.hostNotifiedAt;

    const unreadWhere = and(eq(messages.threadId, threadId), eq(messages.senderId, senderId), readAt ? gt(messages.createdAt, readAt) : undefined);
    const [latest] = await this.db.select().from(messages).where(unreadWhere).orderBy(desc(messages.createdAt), desc(messages.id)).limit(1);
    if (!latest) return 'read';
    if (notifiedAt && latest.createdAt <= notifiedAt) return 'already-notified';
    if (notifiedAt && now.getTime() - notifiedAt.getTime() < NOTIFY_EVERY_MS) {
      const at = notifiedAt.getTime() + NOTIFY_EVERY_MS;
      await this.queue.add('notify', { threadId, recipientId }, { jobId: `notify-${threadId}-${recipientId}-at-${at}`, delay: at - now.getTime() });
      return 'deferred';
    }

    const [recipient] = await this.db.select().from(users).where(eq(users.id, recipientId)).limit(1);
    if (!recipient?.email || recipient.deletedAt) return 'no-email';
    const [sender] = await this.db.select({ firstName: users.firstName }).from(users).where(eq(users.id, senderId)).limit(1);
    const [listing] = await this.db.select({ title: listings.title }).from(listings).where(eq(listings.id, thread.listingId)).limit(1);
    const [count] = await this.db.select({ n: sql<number>`count(*)::int` }).from(messages).where(unreadWhere);

    const preview = visibleBody(latest, await contactUnlocked(this.db, thread));
    await this.notifications.sendEmail(
      {
        template: 'new-message',
        to: recipient.email,
        userId: recipientId,
        data: {
          firstName: recipient.firstName,
          senderName: sender?.firstName ?? 'Someone',
          listingTitle: listing?.title ?? 'your stay',
          preview: preview.length > PREVIEW_CHARS ? `${preview.slice(0, PREVIEW_CHARS - 1)}…` : preview,
          unreadCount: count?.n ?? 1,
          threadUrl: `${this.env.WEB_ORIGIN.replace(/\/$/, '')}/inbox/${threadId}`,
        },
      },
      // Dedupes racing jobs.
      { jobId: `new-message-${threadId}-${recipientId}-${latest.id}` },
    );
    await this.db
      .update(messageThreads)
      .set(asGuest ? { guestNotifiedAt: now } : { hostNotifiedAt: now })
      .where(eq(messageThreads.id, threadId));
    this.logger.debug(`Message email queued for thread ${threadId}`);
    return 'sent';
  }
}
