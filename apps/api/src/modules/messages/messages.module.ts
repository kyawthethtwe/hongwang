import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { MessageEventsService } from './message-events.service';
import { MessagesController } from './messages.controller';
import { MessagesService } from './messages.service';

/** Owner: Messages module. Inbox with masking and SSE; emails go out from the worker module. */
@Module({
  imports: [UsersModule], // SessionsService for open streams
  controllers: [MessagesController],
  providers: [MessagesService, MessageEventsService],
})
export class MessagesModule {}
