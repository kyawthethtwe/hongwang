import {
  ERROR_CODES,
  formatTHB,
  thaiBank,
  type AdminPayoutAccountDto,
  type AdminPayoutDto,
  type EmailTemplate,
  type EmailTemplateData,
  type MarkPayoutFailedInput,
  type MarkPayoutPaidInput,
  type PayoutStatus,
  type RejectPayoutAccountInput,
} from '@hongwang/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { stringify } from 'csv-stringify/sync';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { conflict, notFound } from '../../common/errors';
import { iso, shortName } from '../../common/mappers';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database, type Tx } from '../../database/database.module';
import { bookings, hostLedgerEntries, hostPayoutAccounts, payouts, users } from '../../database/schema';
import { formatEmailDay } from '../bookings/booking-format';
import { NotificationsService } from '../notifications/notifications.service';
import { PayoutAccounts } from '../payouts/payout-accounts.service';
import type { PayoutRow } from '../payouts/payout-ledger.service';
import { csvBaht, selectPayouts, toAdminPayoutDto, toPayoutAccountDto, type PayoutAccountRow } from '../payouts/payouts-core';
import { recordAudit } from './audit';

const LIST_LIMIT = 500;
const RECENT_ACCOUNT_DECISIONS = 20;
const verifier = alias(users, 'verifier');

const ORDER: Record<PayoutStatus, ReturnType<typeof asc>[]> = {
  released: [asc(payouts.releasedAt)],
  scheduled: [asc(payouts.releaseAt)],
  on_hold: [asc(payouts.releaseAt)],
  failed: [desc(payouts.updatedAt)],
  paid: [desc(payouts.paidAt)],
  cancelled: [desc(payouts.updatedAt)],
};

/**
 * Owner: Admin module. The manual payout driver (M4): admins check hosts' bank accounts, download
 * the transfer file, send the transfers from the bank and record each one here. Audit-logged.
 */
@Injectable()
export class AdminPayoutsService {
  private readonly logger = new Logger(AdminPayoutsService.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly abilities: AbilityFactory,
    private readonly accounts: PayoutAccounts,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------- payouts

  async list(admin: AuthUser, status: PayoutStatus): Promise<AdminPayoutDto[]> {
    assertCan(this.abilities.for(admin), 'moderate', 'Payout');
    const rows = await selectPayouts(this.db)
      .where(eq(payouts.status, status))
      .orderBy(...ORDER[status])
      .limit(LIST_LIMIT);
    return rows.map(toAdminPayoutDto);
  }

  /** The bank transfer file: released payouts to verified accounts, oldest first. */
  async exportCsv(admin: AuthUser): Promise<string> {
    assertCan(this.abilities.for(admin), 'moderate', 'Payout');
    const rows = await selectPayouts(this.db)
      .where(and(eq(payouts.status, 'released'), eq(hostPayoutAccounts.status, 'verified'), ne(payouts.hostId, admin.id)))
      .orderBy(asc(payouts.releasedAt));
    const hostIds = [...new Set(rows.map((r) => r.p.hostId))];
    const accounts = hostIds.length ? await this.db.select().from(hostPayoutAccounts).where(inArray(hostPayoutAccounts.userId, hostIds)) : [];
    const byHost = new Map(accounts.map((a) => [a.userId, a]));
    return stringify(
      rows.map((r) => {
        const a = byHost.get(r.p.hostId)!;
        const bank = thaiBank(a.bank);
        return [bank.name, bank.code, this.accounts.accountNumber(a), a.accountName, csvBaht(r.p.amount - r.p.deducted), r.booking.ref, r.hostEmail ?? '', r.p.id];
      }),
      { header: true, columns: ['Bank', 'Bank code', 'Account number', 'Account name', 'Amount (THB)', 'Reference', 'Host email', 'Payout ID'] },
    );
  }

  /** released -> paid: record the bank transfer; the host gets an email. */
  async markPaid(admin: AuthUser, id: string, input: MarkPayoutPaidInput, now = new Date()): Promise<AdminPayoutDto> {
    const p = await this.db.transaction(async (tx) => {
      const row = await this.lockPayout(tx, admin, id, 'released', 'Only a payout waiting to be sent can be marked paid.');
      const [account] = await tx.select().from(hostPayoutAccounts).where(eq(hostPayoutAccounts.userId, row.hostId)).limit(1);
      if (account?.status !== 'verified') throw conflict('Verify the host’s bank account before paying.');
      const net = row.amount - row.deducted;
      await tx
        .update(payouts)
        .set({ status: 'paid', paidAt: now, paidById: admin.id, reference: input.reference, failureReason: null, updatedAt: now })
        .where(eq(payouts.id, id));
      await tx.insert(hostLedgerEntries).values({ hostId: row.hostId, kind: 'payout_sent', amount: -net, bookingId: row.bookingId, payoutId: id, createdById: admin.id });
      await this.audit(tx, admin, 'payout.mark_paid', row, { status: 'paid', reference: input.reference }, `${formatTHB(net)} · ${input.reference}`);
      return { ...row, net, account };
    });
    const dto = await this.one(id);
    await this.emailHost(p.hostId, 'payout-sent', (firstName) => ({
      firstName,
      amount: formatTHB(p.net),
      bankName: thaiBank(p.account.bank).name,
      last4: p.account.accountLast4,
      reference: input.reference,
      stays: `${dto.booking.guestName} · ${formatEmailDay(dto.booking.checkIn)} – ${formatEmailDay(dto.booking.checkOut)}`,
      earningsUrl: `${this.web()}/host/earnings`,
    }));
    return dto;
  }

  /** released -> failed: the bank sent the transfer back. Retry once the host fixes their details. */
  async markFailed(admin: AuthUser, id: string, input: MarkPayoutFailedInput, now = new Date()): Promise<AdminPayoutDto> {
    const row = await this.db.transaction(async (tx) => {
      const p = await this.lockPayout(tx, admin, id, 'released', 'Only a payout waiting to be sent can fail.');
      await tx.update(payouts).set({ status: 'failed', failureReason: input.reason, updatedAt: now }).where(eq(payouts.id, id));
      await this.audit(tx, admin, 'payout.mark_failed', p, { status: 'failed' }, input.reason);
      return p;
    });
    await this.emailHost(row.hostId, 'payout-problem', (firstName) => ({
      firstName,
      kind: 'transfer_failed',
      reason: input.reason,
      amount: formatTHB(row.amount - row.deducted),
      earningsUrl: `${this.web()}/host/earnings`,
    }));
    return this.one(id);
  }

  /** failed -> released: back on the list to send. */
  async retry(admin: AuthUser, id: string, now = new Date()): Promise<AdminPayoutDto> {
    await this.db.transaction(async (tx) => {
      const p = await this.lockPayout(tx, admin, id, 'failed', 'Only a failed payout can be retried.');
      await tx.update(payouts).set({ status: 'released', failureReason: null, updatedAt: now }).where(eq(payouts.id, id));
      await this.audit(tx, admin, 'payout.retry', p, { status: 'released' }, p.failureReason);
    });
    return this.one(id);
  }

  // ---------------------------------------------------------------- bank accounts

  /** Waiting first (oldest change first), then the latest decisions. */
  async accountList(admin: AuthUser): Promise<AdminPayoutAccountDto[]> {
    assertCan(this.abilities.for(admin), 'moderate', 'Payout');
    const waiting = await this.selectAccounts().where(eq(hostPayoutAccounts.status, 'pending')).orderBy(asc(hostPayoutAccounts.updatedAt)).limit(LIST_LIMIT);
    const decided = await this.selectAccounts()
      .where(ne(hostPayoutAccounts.status, 'pending'))
      .orderBy(desc(hostPayoutAccounts.verifiedAt), desc(hostPayoutAccounts.updatedAt))
      .limit(RECENT_ACCOUNT_DECISIONS);
    return [...waiting, ...decided].map((r) => this.toAccountDto(r));
  }

  async verifyAccount(admin: AuthUser, userId: string, now = new Date()): Promise<AdminPayoutAccountDto> {
    await this.decideAccount(admin, userId, now, { status: 'verified' });
    return this.oneAccount(userId);
  }

  async rejectAccount(admin: AuthUser, userId: string, input: RejectPayoutAccountInput, now = new Date()): Promise<AdminPayoutAccountDto> {
    await this.decideAccount(admin, userId, now, { status: 'rejected', reason: input.reason });
    await this.emailHost(userId, 'payout-problem', (firstName) => ({
      firstName,
      kind: 'account_rejected',
      reason: input.reason,
      amount: null,
      earningsUrl: `${this.web()}/host/earnings`,
    }));
    return this.oneAccount(userId);
  }

  private async decideAccount(admin: AuthUser, userId: string, now: Date, d: { status: 'verified' | 'rejected'; reason?: string }) {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ a: hostPayoutAccounts, u: users })
        .from(hostPayoutAccounts)
        .innerJoin(users, eq(users.id, hostPayoutAccounts.userId))
        .where(eq(hostPayoutAccounts.userId, userId))
        .for('update', { of: hostPayoutAccounts })
        .limit(1);
      if (!row) throw notFound('Bank account');
      assertCan(this.abilities.for(admin), 'moderate', 'Payout', { hostId: userId }, 'You can’t check your own bank account.');
      if (row.a.status !== 'pending') throw conflict('This bank account was already checked.', ERROR_CODES.invalidTransition);
      if (d.status === 'verified' && row.u.kycStatus !== 'verified') throw conflict('Verify the host’s ID first: the account name is checked against it.');
      await tx
        .update(hostPayoutAccounts)
        .set({ status: d.status, rejectReason: d.reason ?? null, verifiedById: admin.id, verifiedAt: now, updatedAt: now })
        .where(eq(hostPayoutAccounts.userId, userId));
      await recordAudit(tx, admin.id, {
        action: d.status === 'verified' ? 'payout_account.verify' : 'payout_account.reject',
        targetType: 'user',
        targetId: userId,
        targetLabel: shortName(row.u.firstName, row.u.lastName),
        before: { status: row.a.status },
        after: { status: d.status, bank: row.a.bank, last4: row.a.accountLast4 },
        note: d.reason ?? null,
      });
    });
  }

  // ---------------------------------------------------------------- helpers

  private async lockPayout(tx: Tx, admin: AuthUser, id: string, from: PayoutStatus, message: string): Promise<PayoutRow> {
    const [row] = await tx.select().from(payouts).where(eq(payouts.id, id)).for('update').limit(1);
    if (!row) throw notFound('Payout');
    assertCan(this.abilities.for(admin), 'moderate', 'Payout', { hostId: row.hostId }, 'You can’t pay yourself.');
    if (row.status !== from) throw conflict(message, ERROR_CODES.invalidTransition);
    return row;
  }

  private async audit(tx: Tx, admin: AuthUser, action: 'payout.mark_paid' | 'payout.mark_failed' | 'payout.retry', p: PayoutRow, after: object, note: string | null) {
    const [b] = await tx.select({ ref: bookings.ref }).from(bookings).where(eq(bookings.id, p.bookingId)).limit(1);
    await recordAudit(tx, admin.id, {
      action,
      targetType: 'payout',
      targetId: p.id,
      targetLabel: `${b?.ref ?? 'Payout'} · ${formatTHB(p.amount - p.deducted)}`,
      before: { status: p.status },
      after,
      note,
    });
  }

  private async one(id: string): Promise<AdminPayoutDto> {
    const [row] = await selectPayouts(this.db).where(eq(payouts.id, id)).limit(1);
    if (!row) throw notFound('Payout');
    return toAdminPayoutDto(row);
  }

  private selectAccounts() {
    return this.db
      .select({
        a: hostPayoutAccounts,
        u: { id: users.id, firstName: users.firstName, lastName: users.lastName, kycStatus: users.kycStatus },
        verifierFirst: verifier.firstName,
        verifierLast: verifier.lastName,
        idLegalName: sql<string | null>`(SELECT legal_name FROM kyc_submissions k WHERE k.user_id = ${users.id} AND k.status = 'approved' ORDER BY k.reviewed_at DESC LIMIT 1)`,
      })
      .from(hostPayoutAccounts)
      .innerJoin(users, eq(users.id, hostPayoutAccounts.userId))
      .leftJoin(verifier, eq(verifier.id, hostPayoutAccounts.verifiedById));
  }

  private toAccountDto(r: Awaited<ReturnType<ReturnType<AdminPayoutsService['selectAccounts']>['execute']>>[number]): AdminPayoutAccountDto {
    const a: PayoutAccountRow = r.a;
    return {
      ...toPayoutAccountDto(a),
      host: { id: r.u.id, name: shortName(r.u.firstName, r.u.lastName) },
      accountNumber: this.accounts.accountNumber(a),
      kycStatus: r.u.kycStatus,
      idLegalName: r.idLegalName,
      verifiedBy: a.verifiedById ? { id: a.verifiedById, name: shortName(r.verifierFirst ?? '', r.verifierLast ?? '') } : null,
      verifiedAt: iso(a.verifiedAt),
    };
  }

  private async oneAccount(userId: string): Promise<AdminPayoutAccountDto> {
    const [row] = await this.selectAccounts().where(eq(hostPayoutAccounts.userId, userId)).limit(1);
    if (!row) throw notFound('Bank account');
    return this.toAccountDto(row);
  }

  private async emailHost<T extends EmailTemplate>(hostId: string, template: T, data: (firstName: string) => EmailTemplateData[T]) {
    const [host] = await this.db.select({ firstName: users.firstName, email: users.email, deletedAt: users.deletedAt }).from(users).where(eq(users.id, hostId)).limit(1);
    if (!host?.email || host.deletedAt) return;
    await this.notifications
      .sendEmail({ template, to: host.email, userId: hostId, data: data(host.firstName) })
      .catch((err: unknown) => this.logger.warn(`Payout email not queued: ${String(err)}`));
  }

  private web() {
    return this.env.WEB_ORIGIN.replace(/\/$/, '');
  }
}
