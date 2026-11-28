import type { InboxEvent } from '@hongwang/shared';
import { EventEmitter } from 'node:events';
import type { Env } from '../../config/env';
import { MessageEventsService } from './message-events.service';

class FakeRedis extends EventEmitter {
  static instances: FakeRedis[] = [];
  subscribe = jest.fn(async () => 1);
  unsubscribe = jest.fn(async () => 0);
  publish = jest.fn(async () => 1);
  quit = jest.fn(async () => 'OK');
  constructor() {
    super();
    FakeRedis.instances.push(this);
  }
}
jest.mock('ioredis', () => ({ __esModule: true, default: jest.fn(() => new FakeRedis()) }));

const env = { REDIS_URL: 'redis://localhost:6379' } as Env;

describe('MessageEventsService', () => {
  beforeEach(() => (FakeRedis.instances = []));

  it('publishes each event once per user', async () => {
    const service = new MessageEventsService(env);
    await service.publish(['a', 'b', 'a'], { type: 'message', threadId: 't1' });
    const [pub] = FakeRedis.instances;
    expect(pub!.publish).toHaveBeenCalledTimes(2);
    expect(pub!.publish).toHaveBeenCalledWith('hongwang:inbox:a', JSON.stringify({ type: 'message', threadId: 't1' }));
  });

  it('subscribes on the first stream, delivers to every stream, unsubscribes after the last', () => {
    const service = new MessageEventsService(env);
    const got: InboxEvent[][] = [[], []];
    const s1 = service.events('u1').subscribe((e) => got[0]!.push(e));
    const s2 = service.events('u1').subscribe((e) => got[1]!.push(e));
    const sub = FakeRedis.instances[0]!;
    expect(sub.subscribe).toHaveBeenCalledTimes(1);

    sub.emit('message', 'hongwang:inbox:u1', JSON.stringify({ type: 'read', threadId: 't1' }));
    sub.emit('message', 'hongwang:inbox:u2', JSON.stringify({ type: 'read', threadId: 't2' }));
    sub.emit('message', 'hongwang:inbox:u1', 'not json');
    expect(got).toEqual([[{ type: 'read', threadId: 't1' }], [{ type: 'read', threadId: 't1' }]]);

    s1.unsubscribe();
    expect(sub.unsubscribe).not.toHaveBeenCalled();
    s2.unsubscribe();
    expect(sub.unsubscribe).toHaveBeenCalledWith('hongwang:inbox:u1');
  });

  it('never throws when Redis is down', async () => {
    const service = new MessageEventsService(env);
    await service.publish(['u1'], { type: 'message', threadId: 't0' }); // connects the publisher
    FakeRedis.instances[0]!.publish.mockRejectedValue(new Error('down'));
    const warn = jest.spyOn((service as unknown as { logger: { warn: () => void } }).logger, 'warn').mockImplementation(() => undefined);
    await expect(service.publish(['u1'], { type: 'message', threadId: 't1' })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('signals open streams to end on shutdown', async () => {
    const service = new MessageEventsService(env);
    const done = jest.fn();
    service.closing.subscribe({ complete: done });
    await service.onModuleDestroy();
    expect(done).toHaveBeenCalled();
  });
});
