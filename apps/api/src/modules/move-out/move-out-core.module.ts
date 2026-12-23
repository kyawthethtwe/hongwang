import { Module } from '@nestjs/common';
import { BookingsCoreModule } from '../bookings/bookings-core.module';
import { DisputesCoreModule } from '../disputes/disputes-core.module';
import { PaymentsCoreModule } from '../payments/payments-core.module';
import { PayoutsCoreModule } from '../payouts/payouts-core.module';
import { RentCoreModule } from '../rent/rent-core.module';
import { Deposits } from './deposits.service';
import { MoveOutEmails } from './move-out-emails.service';
import { StayDates } from './stay-dates.service';

/** Owner: Bookings & Payments module. End dates and deposits of monthly stays, shared by the routes, Admin and the worker. */
@Module({
  imports: [BookingsCoreModule, PaymentsCoreModule, PayoutsCoreModule, RentCoreModule, DisputesCoreModule],
  providers: [StayDates, Deposits, MoveOutEmails],
  exports: [StayDates, Deposits],
})
export class MoveOutCoreModule {}
