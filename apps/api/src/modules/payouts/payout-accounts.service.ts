import { thaiBank, type PayoutAccountDto, type ThaiBankId } from '@hongwang/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { decryptField, encryptField } from '../../common/crypto';
import { notFound } from '../../common/errors';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { hostPayoutAccounts, users } from '../../database/schema';
import { NotificationsService } from '../notifications/notifications.service';
import { toPayoutAccountDto, type PayoutAccountRow } from './payouts-core';

export interface SavePayoutAccount {
  bank: ThaiBankId;
  accountName: string;
  /** Digits only (the schema strips dashes and spaces). */
  accountNumber: string;
}

/** Owner: Payouts module. The host's bank account; the number is encrypted at rest. */
@Injectable()
export class PayoutAccounts {
  private readonly logger = new Logger(PayoutAccounts.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly abilities: AbilityFactory,
    private readonly notifications: NotificationsService,
  ) {}

  async find(userId: string): Promise<PayoutAccountRow | null> {
    const [row] = await this.db.select().from(hostPayoutAccounts).where(eq(hostPayoutAccounts.userId, userId)).limit(1);
    return row ?? null;
  }

  /** Full number, for admins and the bank transfer file only. */
  accountNumber(row: Pick<PayoutAccountRow, 'accountNumberEnc'>): string {
    return decryptField(row.accountNumberEnc, this.env.PAYOUT_ENCRYPTION_KEY);
  }

  /** New details go back to `pending` until an admin checks them; a change emails the host. */
  async save(user: AuthUser, input: SavePayoutAccount, now = new Date()): Promise<PayoutAccountDto> {
    assertCan(this.abilities.for(user), 'update', 'Payout', { hostId: user.id });
    const [me] = await this.db
      .select({ firstName: users.firstName, email: users.email })
      .from(users)
      .where(and(eq(users.id, user.id), isNull(users.deletedAt)))
      .limit(1);
    if (!me) throw notFound('User');

    const before = await this.find(user.id);
    const same = before && before.bank === input.bank && before.accountName === input.accountName && this.accountNumber(before) === input.accountNumber;
    if (same && before.status !== 'rejected') return toPayoutAccountDto(before);

    const values = {
      bank: input.bank,
      accountName: input.accountName,
      accountNumberEnc: encryptField(input.accountNumber, this.env.PAYOUT_ENCRYPTION_KEY),
      accountLast4: input.accountNumber.slice(-4),
      status: 'pending' as const,
      rejectReason: null,
      verifiedById: null,
      verifiedAt: null,
      updatedAt: now,
    };
    const [row] = await this.db
      .insert(hostPayoutAccounts)
      .values({ userId: user.id, ...values })
      .onConflictDoUpdate({ target: hostPayoutAccounts.userId, set: values })
      .returning();

    // Bank detail changes are a classic takeover move: tell the owner.
    if (before && me.email) {
      await this.notifications
        .sendEmail({
          template: 'payout-account-changed',
          to: me.email,
          userId: user.id,
          data: { firstName: me.firstName, bankName: thaiBank(input.bank).name, last4: values.accountLast4, earningsUrl: `${this.web()}/host/earnings` },
        })
        .catch((err: unknown) => this.logger.warn(`Bank change email not queued: ${String(err)}`));
    }
    return toPayoutAccountDto(row!);
  }

  private web() {
    return this.env.WEB_ORIGIN.replace(/\/$/, '');
  }
}
