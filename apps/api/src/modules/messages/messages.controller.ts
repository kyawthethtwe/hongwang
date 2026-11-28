import type { MessageDto, Page, ThreadDto, UnreadCountDto } from '@hongwang/shared';
import { Body, Controller, Get, HttpCode, Param, Post, Query, Sse, type MessageEvent } from '@nestjs/common';
import { from, interval, map, merge, Observable, startWith, switchMap, filter, takeUntil } from 'rxjs';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { UserRateLimit } from '../../common/user-rate-limit';
import { SessionsService } from '../users/sessions.service';
import { MessageEventsService } from './message-events.service';
import { MessagesQueryDto, ReportThreadBody, SendMessageBody, StartThreadBody, ThreadIdParams } from './messages.dto';
import { MessagesService } from './messages.service';

/** Keeps proxies from closing an idle stream. */
export const HEARTBEAT_MS = 25_000;
/** Streams re-check the session this often. */
export const SESSION_CHECK_MS = 60_000;

/** Owner: Messages module. Routes: packages/shared/src/schemas/messages.ts. */
@Controller('threads')
export class MessagesController {
  constructor(
    private readonly messages: MessagesService,
    private readonly events: MessageEventsService,
    private readonly sessions: SessionsService,
  ) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<ThreadDto[]> {
    return this.messages.list(user);
  }

  @Get('unread')
  unread(@CurrentUser() user: AuthUser): Promise<UnreadCountDto> {
    return this.messages.unread(user);
  }

  /** SSE: `ready`, then `message` / `read` events and a `ping` every 25 s. */
  @Sse('events')
  stream(@CurrentUser() user: AuthUser): Observable<MessageEvent> {
    const sessionEnded = interval(SESSION_CHECK_MS).pipe(
      switchMap(() => from(this.sessions.findActive(user.sessionId, user.id))),
      filter((active) => !active),
    );
    return merge(
      this.events.events(user.id).pipe(map((e): MessageEvent => ({ type: e.type, data: e }))),
      interval(HEARTBEAT_MS).pipe(map((): MessageEvent => ({ type: 'ping', data: '' }))),
    ).pipe(startWith<MessageEvent>({ type: 'ready', data: '' }), takeUntil(merge(sessionEnded, this.events.closing)));
  }

  @UserRateLimit({ name: 'thread-start', limit: 30, ttlMs: 60 * 60_000, message: 'You’ve started a lot of conversations. Please try again later.' })
  @Post()
  start(@CurrentUser() user: AuthUser, @Body() body: StartThreadBody): Promise<ThreadDto> {
    return this.messages.start(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param() { id }: ThreadIdParams): Promise<ThreadDto> {
    return this.messages.get(user, id);
  }

  @Get(':id/messages')
  listMessages(@CurrentUser() user: AuthUser, @Param() { id }: ThreadIdParams, @Query() query: MessagesQueryDto): Promise<Page<MessageDto>> {
    return this.messages.messages(user, id, query);
  }

  @UserRateLimit({ name: 'message-send', limit: 30, ttlMs: 60_000, message: 'You’re sending messages very fast. Please wait a moment.' })
  @Post(':id/messages')
  send(@CurrentUser() user: AuthUser, @Param() { id }: ThreadIdParams, @Body() body: SendMessageBody): Promise<MessageDto> {
    return this.messages.send(user, id, body);
  }

  @Post(':id/read')
  @HttpCode(204)
  async read(@CurrentUser() user: AuthUser, @Param() { id }: ThreadIdParams): Promise<void> {
    await this.messages.markRead(user, id);
  }

  @Post(':id/report')
  @HttpCode(204)
  async report(@CurrentUser() user: AuthUser, @Param() { id }: ThreadIdParams, @Body() body: ReportThreadBody): Promise<void> {
    await this.messages.report(user, id, body);
  }
}
