import {
  depositDecision,
  depositItemsTotal,
  disputeRef,
  ERROR_CODES,
  formatTHB,
  PAYOUT_RELEASE_DELAY_MS,
  payoutReleaseAt,
  type AdminDisputeDetailDto,
  type AdminDisputeDto,
  type DecideDepositInput,
  type DecideDisputeInput,
  type DisputeOutcome,
  type DisputeStatus,
} from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { badRequest, conflict, notFound } from '../../common/errors';
import { iso, shortName } from '../../common/mappers';
import { InjectDb, type Database } from '../../database/database.module';
import { bookings, depositSettlements, disputes, listings, messages, messageThreads, payouts, users } from '../../database/schema';
import { StorageService } from '../../infra/storage/storage.service';
import { DisputeEmails } from '../disputes/dispute-emails.service';
import { DisputeSettlement } from '../disputes/dispute-settlement.service';
import { Deposits } from '../move-out/deposits.service';
import { toDepositItems } from '../move-out/move-out-core';
import { isStayPayout } from '../payouts/payouts-core';
import { recordAudit } from './audit';

const LIST_LIMIT = 200;
const MESSAGE_LIMIT = 200;
const guest = alias(users, 'dispute_guest');
const host = alias(users, 'dispute_host');
const decider = alias(users, 'dispute_decider');

/** Owner: Admin module. The Disputes tab (design D1): evidence, the conversation and the decision. */
@Injectable()
export class AdminDisputesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly storage: StorageService,
    private readonly settlement: DisputeSettlement,
    private readonly emails: DisputeEmails,
    private readonly deposits: Deposits,
  ) {}

  async list(admin: AuthUser, status: DisputeStatus): Promise<AdminDisputeDto[]> {
    assertCan(this.abilities.for(admin), 'moderate', 'Dispute');
    const rows = await this.select(eq(disputes.status, status))
      .orderBy(status === 'open' ? asc(disputes.createdAt) : desc(disputes.decidedAt))
      .limit(LIST_LIMIT);
    return rows.map((r) => this.toDto(r));
  }

  async detail(admin: AuthUser, id: string): Promise<AdminDisputeDetailDto> {
    assertCan(this.abilities.for(admin), 'moderate', 'Dispute');
    const [r] = await this.select(eq(disputes.id, id)).limit(1);
    if (!r) throw notFound('Dispute');
    const thread = await this.db
      .select({ id: messageThreads.id })
      .from(messageThreads)
      .where(and(eq(messageThreads.listingId, r.b.listingId), eq(messageThreads.guestId, r.b.guestId)))
      .limit(1);
    const msgs = thread[0]
      ? await this.db.select().from(messages).where(eq(messages.threadId, thread[0].id)).orderBy(asc(messages.createdAt), asc(messages.id)).limit(MESSAGE_LIMIT)
      : [];
    const [s] =
      r.d.source === 'deposit' ? await this.db.select().from(depositSettlements).where(eq(depositSettlements.bookingId, r.b.id)).limit(1) : [];
    return {
      ...this.toDto(r),
      description: r.d.description,
      photos: await Promise.all(r.d.photoKeys.map(async (key) => ({ url: await this.storage.privateReadUrl(key) }))),
      messages: msgs.map((m) => ({
        id: m.id,
        sender: m.senderId === r.b.guestId ? ('guest' as const) : ('host' as const),
        body: m.body,
        hadContact: m.hasMaskedContact,
        createdAt: m.createdAt.toISOString(),
      })),
      deposit: s
        ? {
            left: s.status === 'settled' ? (s.kept ?? 0) + (s.refunded ?? 0) : (await this.deposits.balance(this.db, r.b)).left,
            itemsTotal: depositItemsTotal(s.items),
            items: await toDepositItems(this.storage, s.items),
          }
        : null,
      paid: {
        nights: r.b.nights,
        nightsTotal: r.b.nightsTotal,
        cleaningFee: r.b.cleaningFee,
        serviceFee: r.b.serviceFee,
        total: r.b.total,
        hostPayout: r.b.hostPayout,
      },
    };
  }

  /** Guest reports only: refund what the admin chose and release the rest of the payout. */
  async decide(admin: AuthUser, id: string, input: DecideDisputeInput, now = new Date()): Promise<AdminDisputeDetailDto> {
    const done = await this.db.transaction(async (tx) => {
      const [d] = await tx.select().from(disputes).where(eq(disputes.id, id)).for('update').limit(1);
      if (!d) throw notFound('Dispute');
      const [b] = await tx.select().from(bookings).where(eq(bookings.id, d.bookingId)).for('update').limit(1);
      if (!b) throw notFound('Booking');
      assertCan(this.abilities.for(admin), 'moderate', 'Dispute', { guestId: b.guestId, hostId: b.hostId }, 'You can’t decide a dispute about your own stay.');
      if (d.source === 'deposit') throw conflict('This is about a deposit. Decide what the host keeps.', ERROR_CODES.invalidTransition);
      if (d.source !== 'guest') throw conflict('The guest’s bank decides chargebacks. Answer it in the Stripe Dashboard.', ERROR_CODES.invalidTransition);
      if (d.status !== 'open') throw conflict('This dispute was already decided.', ERROR_CODES.invalidTransition);
      if (input.decision === 'partial' && input.nights! > b.nights) {
        throw conflict(`This stay had ${b.nights} nights.`);
      }
      const outcome: DisputeOutcome =
        input.decision === 'partial' ? { decision: 'partial', nights: input.nights!, cleaning: input.cleaning ?? false } : { decision: input.decision };
      const settled = await this.settlement.settle(tx, d, b, outcome, { adminId: admin.id, note: input.note }, now);
      await recordAudit(tx, admin.id, {
        action: 'dispute.decide',
        targetType: 'dispute',
        targetId: d.id,
        targetLabel: `${disputeRef(d.number)} · ${b.ref}`,
        before: { status: d.status },
        after: { decision: outcome.decision, refund: settled.refunded, hostAmount: settled.hostAmount },
        note: `${formatTHB(settled.refunded)} to the guest · ${input.note}`,
      });
      return settled;
    });
    await this.settlement.releaseAfter(done, now);
    await this.emails.decided(id);
    return this.detail(admin, id);
  }

  /** Deposit disputes: what the host keeps of the damage items; the rest of the deposit goes back now. */
  async decideDeposit(admin: AuthUser, id: string, input: DecideDepositInput, now = new Date()): Promise<AdminDisputeDetailDto> {
    const done = await this.db.transaction(async (tx) => {
      const [d] = await tx.select().from(disputes).where(eq(disputes.id, id)).for('update').limit(1);
      if (!d) throw notFound('Dispute');
      const [b] = await tx.select().from(bookings).where(eq(bookings.id, d.bookingId)).limit(1);
      if (!b) throw notFound('Booking');
      assertCan(this.abilities.for(admin), 'moderate', 'Dispute', { guestId: b.guestId, hostId: b.hostId }, 'You can’t decide a dispute about your own stay.');
      if (d.source !== 'deposit') throw conflict('This isn’t a deposit dispute.', ERROR_CODES.invalidTransition);
      if (d.status !== 'open') throw conflict('This dispute was already decided.', ERROR_CODES.invalidTransition);
      const s = await this.deposits.lock(tx, b.id);
      if (!s) throw notFound('Deposit');
      const asked = depositItemsTotal(s.items);
      if (input.keep > asked) throw badRequest(`The host asked for ${formatTHB(asked)}.`, [{ path: ['keep'], message: `At most ${formatTHB(asked)}` }]);
      const settled = await this.deposits.settle(tx, s, b, input.keep, 'disputed', now);
      const decision = depositDecision(asked, settled.kept);
      await tx
        .update(disputes)
        .set({ status: 'decided', decision, refundAmount: settled.refunded, hostAmount: settled.kept, note: input.note, decidedById: admin.id, decidedAt: now, updatedAt: now })
        .where(eq(disputes.id, d.id));
      await recordAudit(tx, admin.id, {
        action: 'dispute.decide',
        targetType: 'dispute',
        targetId: d.id,
        targetLabel: `${disputeRef(d.number)} · ${b.ref}`,
        before: { status: d.status },
        after: { decision, refund: settled.refunded, hostAmount: settled.kept },
        note: `${formatTHB(settled.kept)} of ${formatTHB(asked)} to the host · ${input.note}`,
      });
      return settled;
    });
    await this.deposits.afterSettled(done);
    return this.detail(admin, id);
  }

  private select(where: SQL) {
    return this.db
      .select({
        d: disputes,
        b: bookings,
        listingTitle: listings.title,
        checkInFrom: listings.checkInFrom,
        guest: { id: guest.id, firstName: guest.firstName, lastName: guest.lastName },
        host: { id: host.id, firstName: host.firstName, lastName: host.lastName },
        decider: { id: decider.id, firstName: decider.firstName, lastName: decider.lastName },
        payout: { status: payouts.status, amount: payouts.amount },
      })
      .from(disputes)
      .innerJoin(bookings, eq(bookings.id, disputes.bookingId))
      .innerJoin(listings, eq(listings.id, bookings.listingId))
      .innerJoin(guest, eq(guest.id, bookings.guestId))
      .innerJoin(host, eq(host.id, bookings.hostId))
      .leftJoin(decider, eq(decider.id, disputes.decidedById))
      .leftJoin(payouts, and(eq(payouts.bookingId, bookings.id), isStayPayout(payouts)))
      .where(where);
  }

  private toDto(r: Awaited<ReturnType<AdminDisputesService['select']>>[number]): AdminDisputeDto {
    const { d, b } = r;
    return {
      id: d.id,
      ref: disputeRef(d.number),
      source: d.source,
      status: d.status,
      reason: d.reason,
      booking: { id: b.id, ref: b.ref, checkIn: b.checkIn, checkOut: b.checkOut, nights: b.nights, listingTitle: r.listingTitle },
      guest: { id: r.guest.id, name: shortName(r.guest.firstName, r.guest.lastName) },
      host: { id: r.host.id, name: shortName(r.host.firstName, r.host.lastName) },
      checkInAt: new Date(payoutReleaseAt(b.checkIn, r.checkInFrom).getTime() - PAYOUT_RELEASE_DELAY_MS).toISOString(),
      guestPaid: b.total,
      payout: r.payout?.status ? { status: r.payout.status, amount: r.payout.amount } : null,
      openedAt: d.createdAt.toISOString(),
      decision: d.decision,
      refundAmount: d.refundAmount,
      hostAmount: d.hostAmount,
      note: d.note,
      decidedAt: iso(d.decidedAt),
      decidedBy: r.decider?.id ? { id: r.decider.id, name: shortName(r.decider.firstName, r.decider.lastName) } : null,
      stripeDisputeId: d.stripeDisputeId,
      disputedAmount: d.disputedAmount,
    };
  }
}
