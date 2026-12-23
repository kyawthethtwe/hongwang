import { Module } from '@nestjs/common';
import { AppModule } from './app.module';
import { WorkerModule } from './worker.module';

/** Entrypoint module of src/combined.ts: HTTP routes and BullMQ consumers together. */
@Module({ imports: [AppModule, WorkerModule] })
export class CombinedModule {}
