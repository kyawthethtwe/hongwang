import 'reflect-metadata';
import { Logger } from 'nestjs-pino';
import { startHttpApp } from './bootstrap';
import { CombinedModule } from './combined.module';
import { WorkerLifecycle } from './modules/notifications/worker-lifecycle';

/** The API and the worker in one process, for a free host that runs only one (render.yaml). */
async function bootstrap() {
  const app = await startHttpApp(CombinedModule);
  const queues = app.get(WorkerLifecycle).consumedQueues();
  app.get(Logger).log(`API started, also consuming ${queues.map((q) => q.queue).join(', ')}`);
}

void bootstrap();
