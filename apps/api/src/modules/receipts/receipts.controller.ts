import { receiptParamsSchema, type ReceiptLinkDto } from '@hongwang/shared';
import { Controller, Get, Param } from '@nestjs/common';
import { createZodDto } from 'nestjs-zod';
import { CurrentUser, type AuthUser } from '../../common/auth';
import { Receipts } from './receipts.service';

class ReceiptParamsDto extends createZodDto(receiptParamsSchema) {}

/** Owner: Bookings & Payments module. Routes: packages/shared/src/schemas/receipts.ts. */
@Controller('bookings/:id/receipts')
export class ReceiptsController {
  constructor(private readonly receipts: Receipts) {}

  @Get(':seq')
  link(@CurrentUser() user: AuthUser, @Param() params: ReceiptParamsDto): Promise<ReceiptLinkDto> {
    return this.receipts.link(user, params.id, params.seq);
  }
}
