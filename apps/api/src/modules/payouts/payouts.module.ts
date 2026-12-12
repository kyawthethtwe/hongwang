import { Module } from '@nestjs/common';
import { EarningsService } from './earnings.service';
import { PayoutsController } from './payouts.controller';
import { PayoutsCoreModule } from './payouts-core.module';

/**
 * Owner: Payouts module (M4). Host side: Earnings and the bank account. Admins send the transfers
 * (AdminPayoutsService); release jobs run in PayoutsWorkerModule.
 */
@Module({
  imports: [PayoutsCoreModule],
  controllers: [PayoutsController],
  providers: [EarningsService],
  exports: [PayoutsCoreModule],
})
export class PayoutsModule {}
