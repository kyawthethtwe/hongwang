import { Module } from '@nestjs/common';
import { BookingsCoreModule } from '../bookings/bookings-core.module';
import { DisputesCoreModule } from '../disputes/disputes-core.module';
import { PayoutsCoreModule } from '../payouts/payouts-core.module';
import { ReceiptsCoreModule } from '../receipts/receipts-core.module';
import { RentCoreModule } from '../rent/rent-core.module';
import { PaymentsController } from './payments.controller';
import { PaymentsCoreModule } from './payments-core.module';
import { PaymentsService } from './payments.service';

/**
 * Owner: Bookings & Payments module.
 * Stripe PaymentIntents (test mode), webhook confirmation, refunds, dev simulate endpoint.
 */
@Module({
  imports: [PaymentsCoreModule, BookingsCoreModule, PayoutsCoreModule, DisputesCoreModule, RentCoreModule, ReceiptsCoreModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
