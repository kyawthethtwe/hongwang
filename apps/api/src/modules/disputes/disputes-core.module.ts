import { Module } from '@nestjs/common';
import { PaymentsCoreModule } from '../payments/payments-core.module';
import { PayoutsCoreModule } from '../payouts/payouts-core.module';
import { Chargebacks } from './chargebacks.service';
import { DisputeEmails } from './dispute-emails.service';
import { DisputeSettlement } from './dispute-settlement.service';

/** Owner: Disputes module. Settlement, emails and chargebacks, shared by Disputes, Admin and Payments without cycles. */
@Module({
  imports: [PaymentsCoreModule, PayoutsCoreModule],
  providers: [DisputeSettlement, DisputeEmails, Chargebacks],
  exports: [DisputeSettlement, DisputeEmails, Chargebacks],
})
export class DisputesCoreModule {}
