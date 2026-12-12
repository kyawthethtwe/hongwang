import { Module } from '@nestjs/common';
import { PayoutAccounts } from './payout-accounts.service';
import { PayoutLedger } from './payout-ledger.service';

/**
 * Owner: Payouts module. The ledger and bank accounts, with no dependency on the bookings module,
 * so Bookings, Payments, Host, Admin and the worker can all import it without cycles.
 */
@Module({ providers: [PayoutLedger, PayoutAccounts], exports: [PayoutLedger, PayoutAccounts] })
export class PayoutsCoreModule {}
