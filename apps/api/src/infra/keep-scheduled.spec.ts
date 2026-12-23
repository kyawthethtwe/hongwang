import { EventEmitter } from 'node:events';
import type { Queue } from 'bullmq';
import { keepScheduled } from './keep-scheduled';

describe('keepScheduled', () => {
  it('schedules at once, and again each time Redis comes back', async () => {
    const client = new EventEmitter();
    const schedule = jest.fn().mockResolvedValue(undefined);
    await keepScheduled({ name: 'rent', client: Promise.resolve(client) } as unknown as Queue, schedule);
    expect(schedule).toHaveBeenCalledTimes(1);

    client.emit('ready');
    expect(schedule).toHaveBeenCalledTimes(2);
  });

  it('survives a failure when Redis drops again', async () => {
    const client = new EventEmitter();
    const schedule = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValue(new Error('Connection is closed.'));
    await keepScheduled({ name: 'rent', client: Promise.resolve(client) } as unknown as Queue, schedule);
    client.emit('ready');
    await new Promise((resolve) => setImmediate(resolve));
    expect(schedule).toHaveBeenCalledTimes(2);
  });
});
