import {
  adminDisputesQuerySchema,
  adminPayoutsQuerySchema,
  decideDepositInputSchema,
  decideDisputeInputSchema,
  adminUsersQuerySchema,
  auditQuerySchema,
  idParamSchema,
  markPayoutFailedInputSchema,
  markPayoutPaidInputSchema,
  rejectIdentityInputSchema,
  rejectPayoutAccountInputSchema,
  requestChangesInputSchema,
  resolveReportInputSchema,
  suspendUserInputSchema,
} from '@hongwang/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export class IdParams extends createZodDto(idParamSchema) {}
export class ThreadIdParams extends createZodDto(z.object({ threadId: z.uuid() })) {}
export class RequestChangesBody extends createZodDto(requestChangesInputSchema) {}
export class SuspendUserBody extends createZodDto(suspendUserInputSchema) {}
export class ResolveReportBody extends createZodDto(resolveReportInputSchema) {}
export class AdminUsersQueryDto extends createZodDto(adminUsersQuerySchema) {}
export class RejectIdentityBody extends createZodDto(rejectIdentityInputSchema) {}
export class AuditQueryDto extends createZodDto(auditQuerySchema) {}
export class AdminPayoutsQueryDto extends createZodDto(adminPayoutsQuerySchema) {}
export class MarkPayoutPaidBody extends createZodDto(markPayoutPaidInputSchema) {}
export class MarkPayoutFailedBody extends createZodDto(markPayoutFailedInputSchema) {}
export class RejectPayoutAccountBody extends createZodDto(rejectPayoutAccountInputSchema) {}
export class AdminDisputesQueryDto extends createZodDto(adminDisputesQuerySchema) {}
export class DecideDisputeBody extends createZodDto(decideDisputeInputSchema) {}
export class DecideDepositBody extends createZodDto(decideDepositInputSchema) {}
