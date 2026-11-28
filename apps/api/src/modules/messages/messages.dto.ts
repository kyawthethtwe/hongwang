import {
  idParamSchema,
  messagesQuerySchema,
  reportThreadInputSchema,
  sendMessageInputSchema,
  startThreadInputSchema,
} from '@hongwang/shared';
import { createZodDto } from 'nestjs-zod';

export class StartThreadBody extends createZodDto(startThreadInputSchema) {}
export class SendMessageBody extends createZodDto(sendMessageInputSchema) {}
export class ReportThreadBody extends createZodDto(reportThreadInputSchema) {}
export class MessagesQueryDto extends createZodDto(messagesQuerySchema) {}
export class ThreadIdParams extends createZodDto(idParamSchema) {}
