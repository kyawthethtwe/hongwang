import { disputeRefund, hostPayoutAfterRefund, type DisputeOutcome, type Satang } from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';
import type { DbOrTx } from '../../database/database.module';
import { bookings, disputes } from '../../database/schema';
import type { BookingRow } from '../bookings/booking-transitions';
import { RefundsService } from '../payments/refunds.service';
import { PayoutLedger } from '../payouts/payout-ledger.service';
import type { DisputeRow } from './disputes-core';

export interface Settled {
  refunded: Satang;
  hostAmount: Satang | null;
  /** Payout due for release right after the commit. */
  releaseId: string | null;
}

/**
 * Owner: Disputes module. Closes a dispute inside the caller's transaction: refunds the guest (guest
 * reports), records the decision and settles the payout. Used by the admin decision and by chargebacks.
 */
@Injectable()
export class DisputeSettlement {
  constructor(
    private readonly refunds: RefundsService,
    private readonly ledger: PayoutLedger,
  ) {}

  async settle(
    tx: DbOrTx,
    d: DisputeRow,
    b: BookingRow,
    outcome: DisputeOutcome,
    by: { adminId: string | null; note: string | null },
    now: Date,
  ): Promise<Settled> {
    let refunded = 0;
    let keep: Satang | null;
    if (d.source === 'guest') {
      const quote = disputeRefund(b, outcome);
      refunded = await this.refunds.refund(tx, b.id, quote.refundTotal, 'dispute');
      if (refunded > 0) {
        await tx.update(bookings).set({ refundAmount: (b.refundAmount ?? 0) + refunded, updatedAt: now }).where(eq(bookings.id, b.id));
      }
      keep = hostPayoutAfterRefund(b, quote);
    } else {
      // A lost chargeback: the bank already gave the guest their money back.
      refunded = outcome.decision === 'full' ? (d.disputedAmount ?? b.total) : 0;
      keep = outcome.decision === 'full' ? 0 : null;
    }

    const [other] = await tx
      .select({ id: disputes.id })
      .from(disputes)
      .where(and(eq(disputes.bookingId, b.id), eq(disputes.status, 'open'), ne(disputes.source, 'deposit'), ne(disputes.id, d.id)))
      .limit(1);
    const payout = await this.ledger.settleDispute(
      tx,
      b.id,
      keep,
      { kind: d.source === 'chargeback' ? 'chargeback' : 'stay_reversal', stillHeld: !!other },
      now,
    );
    const hostAmount = payout?.amount ?? keep ?? b.hostPayout;
    const releaseId = payout?.releaseId ?? null;
    await tx
      .update(disputes)
      .set({
        status: 'decided',
        decision: outcome.decision,
        refundedNights: outcome.decision === 'partial' ? outcome.nights : null,
        refundedCleaning: outcome.decision === 'partial' ? outcome.cleaning : null,
        refundAmount: refunded,
        hostAmount,
        note: by.note,
        decidedById: by.adminId,
        decidedAt: now,
        updatedAt: now,
      })
      .where(eq(disputes.id, d.id));
    return { refunded, hostAmount, releaseId };
  }

  /** After the commit: a payout whose release time passed during the hold goes out now. */
  async releaseAfter(s: Settled, now: Date): Promise<void> {
    if (s.releaseId) await this.ledger.release(s.releaseId, now);
  }
}
