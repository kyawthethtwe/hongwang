import { Module } from '@nestjs/common';
import { PaymentsCoreModule } from '../payments/payments-core.module';
import { RentCoreModule } from './rent-core.module';
import { RentController } from './rent.controller';
import { RentService } from './rent.service';

/** Owner: Bookings & Payments module. Monthly rent routes: the schedule, autopay and paying a month. */
@Module({
  imports: [RentCoreModule, PaymentsCoreModule],
  controllers: [RentController],
  providers: [RentService],
})
export class RentModule {}
