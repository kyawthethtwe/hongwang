import type { InboxEvent } from '@hongwang/shared';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { Observable, Subject, type Subscriber } from 'rxjs';
import { ENV, type Env } from '../../config/env';
import { redisConnection } from '../../infra/queues.module';

const channel = (userId: string) => `hongwang:inbox:${userId}`;

/** Live inbox events over Redis pub/sub, for any API instance. Best effort: the web polls if it fails. */
@Injectable()
export class MessageEventsService implements OnModuleDestroy {
  private readonly logger = new Logger(MessageEventsService.name);
  private pub: Redis | null = null;
  private sub: Redis | null = null;
  private readonly listeners = new Map<string, Set<Subscriber<InboxEvent>>>();
  /** Ends open streams on shutdown; otherwise the server can't close. */
  readonly closing = new Subject<void>();

  constructor(@Inject(ENV) private readonly env: Env) {}

  /** Sends the event to each user's streams. Never throws. */
  async publish(userIds: string[], event: InboxEvent): Promise<void> {
    try {
      const pub = this.publisher();
      await Promise.all([...new Set(userIds)].map((id) => pub.publish(channel(id), JSON.stringify(event))));
    } catch (err) {
      this.logger.warn(`Inbox event not published: ${String(err)}`);
    }
  }

  /** The user's events; unsubscribes from Redis after their last stream closes. */
  events(userId: string): Observable<InboxEvent> {
    return new Observable<InboxEvent>((subscriber) => {
      let set = this.listeners.get(userId);
      if (!set) {
        set = new Set();
        this.listeners.set(userId, set);
        this.subscriber()
          .subscribe(channel(userId))
          .catch((err: unknown) => this.logger.warn(`Inbox subscribe failed: ${String(err)}`));
      }
      set.add(subscriber);
      return () => {
        set.delete(subscriber);
        if (set.size === 0 && this.listeners.get(userId) === set) {
          this.listeners.delete(userId);
          this.sub?.unsubscribe(channel(userId)).catch(() => undefined);
        }
      };
    });
  }

  async onModuleDestroy() {
    this.closing.next();
    this.closing.complete();
    for (const client of [this.pub, this.sub]) await client?.quit().catch(() => undefined);
  }

  private publisher(): Redis {
    this.pub ??= this.connect('publisher');
    return this.pub;
  }

  private subscriber(): Redis {
    if (!this.sub) {
      this.sub = this.connect('subscriber');
      this.sub.on('message', (ch: string, payload: string) => this.deliver(ch, payload));
    }
    return this.sub;
  }

  private connect(role: string): Redis {
    const client = new Redis({ ...redisConnection(this.env.REDIS_URL), maxRetriesPerRequest: 1, lazyConnect: false });
    client.on('error', (err: Error) => this.logger.warn(`Inbox Redis ${role}: ${err.message}`));
    return client;
  }

  private deliver(ch: string, payload: string) {
    const userId = ch.slice(channel('').length);
    const set = this.listeners.get(userId);
    if (!set) return;
    let event: InboxEvent;
    try {
      event = JSON.parse(payload) as InboxEvent;
    } catch {
      return;
    }
    for (const s of set) s.next(event);
  }
}
