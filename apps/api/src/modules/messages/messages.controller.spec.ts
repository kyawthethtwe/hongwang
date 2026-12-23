import type { InboxEvent } from '@hongwang/shared';
import type { MessageEvent } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { SessionsService } from '../users/sessions.service';
import type { MessageEventsService } from './message-events.service';
import { HEARTBEAT_MS, MessagesController, SESSION_CHECK_MS } from './messages.controller';
import type { MessagesService } from './messages.service';

const user = { id: 'u1', role: 'user' as const, sessionId: 's1' };

function setup(active: boolean) {
  const inbox = new Subject<InboxEvent>();
  const events = { events: jest.fn(() => inbox.asObservable()), closing: new Subject<void>() };
  const sessions = { findActive: jest.fn(async () => (active ? { role: 'user' } : null)) };
  const controller = new MessagesController({} as MessagesService, events as unknown as MessageEventsService, sessions as unknown as SessionsService);
  const got: MessageEvent[] = [];
  let ended = false;
  controller.stream(user).subscribe({ next: (e) => got.push(e), complete: () => (ended = true) });
  return { inbox, events, sessions, got, ended: () => ended };
}

describe('GET /threads/events', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('says ready, forwards events and pings', async () => {
    const s = setup(true);
    s.inbox.next({ type: 'message', threadId: 't1' });
    await jest.advanceTimersByTimeAsync(HEARTBEAT_MS);
    expect(s.got).toEqual([
      { type: 'ready', data: '' },
      { type: 'message', data: { type: 'message', threadId: 't1' } },
      { type: 'ping', data: '' },
    ]);
    expect(s.ended()).toBe(false);
  });

  it('ends when the session is no longer active', async () => {
    const s = setup(false);
    await jest.advanceTimersByTimeAsync(SESSION_CHECK_MS);
    expect(s.sessions.findActive).toHaveBeenCalledWith('s1', 'u1');
    expect(s.ended()).toBe(true);
  });

  it('ends on shutdown', () => {
    const s = setup(true);
    s.events.closing.next();
    expect(s.ended()).toBe(true);
  });
});
