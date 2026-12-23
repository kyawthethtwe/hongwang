import { Module } from '@nestjs/common';
import { ReceiptsController } from './receipts.controller';
import { ReceiptsCoreModule } from './receipts-core.module';

/** Owner: Bookings & Payments module. The receipt download route. */
@Module({ imports: [ReceiptsCoreModule], controllers: [ReceiptsController] })
export class ReceiptsModule {}
