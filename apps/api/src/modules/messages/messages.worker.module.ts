import { Module } from '@nestjs/common';
import { MessageNotificationsProcessor } from './message-notifications.processor';

/** Owner: Messages module. "New message" email consumer; imported only by src/worker.module.ts. */
@Module({ providers: [MessageNotificationsProcessor] })
export class MessagesWorkerModule {}
