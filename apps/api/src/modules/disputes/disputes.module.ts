import { Module } from '@nestjs/common';
import { BookingsCoreModule } from '../bookings/bookings-core.module';
import { PayoutsCoreModule } from '../payouts/payouts-core.module';
import { DisputesController } from './disputes.controller';
import { DisputesCoreModule } from './disputes-core.module';
import { DisputesService } from './disputes.service';

/** Owner: Disputes module (M4). Guests report a problem; admins decide in the Admin module; chargebacks come from Stripe. */
@Module({
  imports: [DisputesCoreModule, BookingsCoreModule, PayoutsCoreModule],
  controllers: [DisputesController],
  providers: [DisputesService],
})
export class DisputesModule {}
