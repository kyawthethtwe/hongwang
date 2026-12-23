import { Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';

/**
 * Registers a queue's repeating job now, and again each time Redis comes back: a Redis that keeps
 * nothing on disk (Render's free plan) forgets it on every restart.
 */
export async function keepScheduled(queue: Queue, schedule: () => Promise<unknown>): Promise<void> {
  await schedule();
  const client = await queue.client;
  client.on('ready', () => {
    schedule().catch((err: unknown) => {
      new Logger('Schedules').error(`Could not register the ${queue.name} schedule again: ${err instanceof Error ? err.message : String(err)}`);
    });
  });
}
