import { Injectable, Logger } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type Stripe from 'stripe';
import { InjectDb, type Database } from '../../database/database.module';
import { bookings, disputes, payments } from '../../database/schema';
import { PayoutLedger } from '../payouts/payout-ledger.service';
import { DisputeEmails } from './dispute-emails.service';
import { DisputeSettlement } from './dispute-settlement.service';

/** Stripe statuses that end a dispute in our favour (an inquiry that closed counts too). */
const WON = new Set<Stripe.Dispute.Status>(['won', 'warning_closed']);

/**
 * Owner: Disputes module. Card chargebacks from the Stripe webhook: created holds the payout,
 * closed settles it (lost: the host gets nothing, or owes it if already paid). Idempotent per Stripe dispute.
 */
@Injectable()
export class Chargebacks {
  private readonly logger = new Logger(Chargebacks.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ledger: PayoutLedger,
    private readonly settlement: DisputeSettlement,
    private readonly emails: DisputeEmails,
  ) {}

  async opened(stripe: Stripe, dispute: Stripe.Dispute, now = new Date()): Promise<void> {
    const bookingId = await this.bookingFor(stripe, dispute);
    if (!bookingId) return;
    const id = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(disputes)
        .values({ bookingId, source: 'chargeback', stripeDisputeId: dispute.id, disputedAmount: dispute.amount, createdAt: now })
        .onConflictDoNothing({ target: disputes.stripeDisputeId })
        .returning({ id: disputes.id });
      if (!row) return null;
      await this.ledger.hold(tx, bookingId, now);
      return row.id;
    });
    if (id) await this.emails.opened(id);
  }

  async closed(stripe: Stripe, dispute: Stripe.Dispute, now = new Date()): Promise<void> {
    // A close can arrive without the created event (missed or before this code): record it first.
    await this.opened(stripe, dispute, now);
    const done = await this.db.transaction(async (tx) => {
      const [d] = await tx
        .select()
        .from(disputes)
        .where(and(eq(disputes.stripeDisputeId, dispute.id), eq(disputes.status, 'open')))
        .for('update')
        .limit(1);
      if (!d) return null;
      const [b] = await tx.select().from(bookings).where(eq(bookings.id, d.bookingId)).for('update').limit(1);
      if (!b) return null;
      const outcome = WON.has(dispute.status) ? ({ decision: 'none' } as const) : ({ decision: 'full' } as const);
      const settled = await this.settlement.settle(tx, d, b, outcome, { adminId: null, note: null }, now);
      return { id: d.id, settled };
    });
    if (!done) return;
    await this.settlement.releaseAfter(done.settled, now);
    await this.emails.decided(done.id);
  }

  private async bookingFor(stripe: Stripe, dispute: Stripe.Dispute): Promise<string | null> {
    let pi = typeof dispute.payment_intent === 'string' ? dispute.payment_intent : (dispute.payment_intent?.id ?? null);
    if (!pi) {
      const chargeId = typeof dispute.charge === 'string' ? dispute.charge : dispute.charge.id;
      const charge = await stripe.charges.retrieve(chargeId);
      pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : (charge.payment_intent?.id ?? null);
    }
    if (!pi) return null;
    const [pay] = await this.db.select({ bookingId: payments.bookingId }).from(payments).where(eq(payments.stripePaymentIntentId, pi)).limit(1);
    if (!pay) this.logger.warn({ dispute: dispute.id, paymentIntent: pi }, 'Chargeback for a payment we don’t know');
    return pay?.bookingId ?? null;
  }
}
