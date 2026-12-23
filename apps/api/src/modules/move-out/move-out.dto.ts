import { disputeDepositInputSchema, disputeUploadInputSchema, giveNoticeInputSchema, idParamSchema, sendDepositItemsInputSchema, stayLongerInputSchema } from '@hongwang/shared';
import { createZodDto } from 'nestjs-zod';

export class MoveOutParams extends createZodDto(idParamSchema) {}
export class GiveNoticeBody extends createZodDto(giveNoticeInputSchema) {}
export class StayLongerBody extends createZodDto(stayLongerInputSchema) {}
export class DepositUploadBody extends createZodDto(disputeUploadInputSchema) {}
export class SendDepositItemsBody extends createZodDto(sendDepositItemsInputSchema) {}
export class DisputeDepositBody extends createZodDto(disputeDepositInputSchema) {}
