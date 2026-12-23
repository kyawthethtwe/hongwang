import { Module } from '@nestjs/common';
import { BookingsCoreModule } from '../bookings/bookings-core.module';
import { PaymentsCoreModule } from '../payments/payments-core.module';
import { PayoutsCoreModule } from '../payouts/payouts-core.module';
import { ReceiptsCoreModule } from '../receipts/receipts-core.module';
import { RentEmails } from './rent-emails.service';
import { RentPayments } from './rent-payments.service';

/** Owner: Bookings & Payments module. Monthly rent, shared by Payments (webhook), the rent routes and the worker. */
@Module({
  imports: [BookingsCoreModule, PaymentsCoreModule, PayoutsCoreModule, ReceiptsCoreModule],
  providers: [RentPayments, RentEmails],
  exports: [RentPayments],
})
export class RentCoreModule {}
