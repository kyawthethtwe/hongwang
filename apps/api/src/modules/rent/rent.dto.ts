import { idParamSchema, rentAutopayInputSchema, rentIntentInputSchema, rentParamsSchema } from '@hongwang/shared';
import { createZodDto } from 'nestjs-zod';

export class RentBookingParams extends createZodDto(idParamSchema) {}
export class RentMonthParams extends createZodDto(rentParamsSchema) {}
export class RentAutopayBody extends createZodDto(rentAutopayInputSchema) {}
export class RentIntentBody extends createZodDto(rentIntentInputSchema) {}
