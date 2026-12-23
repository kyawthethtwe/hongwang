import { todayInBangkok, type EarningsDto, type HostPayoutDto } from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, ne } from 'drizzle-orm';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { InjectDb, type Database } from '../../database/database.module';
import { payouts } from '../../database/schema';
import { PayoutAccounts } from './payout-accounts.service';
import { PayoutLedger } from './payout-ledger.service';
import { earningsCsv, selectPayouts, toHostPayoutDto, toPayoutAccountDto } from './payouts-core';

const PAID_LIMIT = 100;
const UPCOMING = new Set(['scheduled', 'on_hold', 'released', 'failed']);

/** Owner: Payouts module. The host's Earnings page (design C7). */
@Injectable()
export class EarningsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly accounts: PayoutAccounts,
    private readonly ledger: PayoutLedger,
  ) {}

  async earnings(user: AuthUser, now = new Date()): Promise<EarningsDto> {
    const all = await this.payouts(user);
    const month = todayInBangkok(now).slice(0, 7);
    const upcoming = all.filter((p) => UPCOMING.has(p.status)).sort((a, b) => a.releaseAt.localeCompare(b.releaseAt));
    const paid = all.filter((p) => p.status === 'paid');
    const paidThisMonth = paid.filter((p) => todayInBangkok(new Date(p.paidAt!)).startsWith(month));
    const [account, debt] = await Promise.all([this.accounts.find(user.id), this.ledger.hostDebt(this.db, user.id)]);
    return {
      upcoming: { amount: upcoming.reduce((s, p) => s + p.net, 0), count: upcoming.length, nextReleaseAt: upcoming.find((p) => p.status === 'scheduled')?.releaseAt ?? null },
      paidThisMonth: { month, amount: paidThisMonth.reduce((s, p) => s + p.net, 0), count: paidThisMonth.length },
      feesOwed: Math.max(0, debt),
      account: account ? toPayoutAccountDto(account) : null,
      upcomingPayouts: upcoming,
      paidPayouts: paid.slice(0, PAID_LIMIT),
    };
  }

  async exportCsv(user: AuthUser): Promise<string> {
    return earningsCsv(await this.payouts(user));
  }

  /** Every payout but cancelled ones, newest paid first. */
  private async payouts(user: AuthUser): Promise<HostPayoutDto[]> {
    assertCan(this.abilities.for(user), 'read', 'Payout', { hostId: user.id });
    const rows = await selectPayouts(this.db)
      .where(and(eq(payouts.hostId, user.id), ne(payouts.status, 'cancelled')))
      .orderBy(desc(payouts.paidAt), desc(payouts.releaseAt))
      .limit(1000);
    return rows.map(toHostPayoutDto);
  }
}
