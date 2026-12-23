import type { EmailJob, ReceiptLinkDto } from '@hongwang/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { AbilityFactory, assertCan, sub } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { notFound } from '../../common/errors';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { bookings, payments, receipts, rentPayments } from '../../database/schema';
import type { MailAttachment } from '../../infra/mail/mail.service';
import { StorageService } from '../../infra/storage/storage.service';
import { receiptDetails } from './receipt-details';
import { renderReceipt, type ReceiptPdf } from './receipt-pdf';

const PDF = 'application/pdf';
const fileName = (number: string) => `hongwang-receipt-${number}.pdf`;

/** Owner: Bookings & Payments module. One receipt per successful payment (packages/shared/src/schemas/receipts.ts). */
@Injectable()
export class Receipts {
  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly abilities: AbilityFactory,
    private readonly storage: StorageService,
  ) {}

  /** In the transaction that marks the payment paid: copies the details. A month paid twice keeps its first receipt. */
  async record(tx: DbOrTx, paymentId: string): Promise<void> {
    const pay = await tx.query.payments.findFirst({
      where: eq(payments.id, paymentId),
      with: { booking: { with: { listing: true, guest: true } }, rentPayment: true },
    });
    if (!pay?.paidAt) return;
    const b = pay.booking;
    const details = receiptDetails({ payment: pay, booking: b, month: pay.rentPayment, listing: b.listing, guest: b.guest }, this.isTest(pay.provider));
    // Ignoring a clash matters: an error here would undo the payment.
    await tx.insert(receipts).values({ paymentId: pay.id, bookingId: b.id, seq: pay.rentPayment?.seq ?? 1, details }).onConflictDoNothing();
  }

  /** A 5-minute download link for the guest or an admin. */
  async link(user: AuthUser, bookingId: string, seq: number): Promise<ReceiptLinkDto> {
    const [b] = await this.db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
    const ability = this.abilities.for(user);
    if (!b || !ability.can('read', sub('Booking', b))) throw notFound('Booking');
    assertCan(ability, 'read', 'Receipt', b, 'Only the guest can open this receipt.');
    const r = await this.load(bookingId, seq);
    if (!r) throw notFound('Receipt');
    if (!(await this.storage.existsPrivate(r.key))) await this.storage.putPrivate(r.key, await renderReceipt(r), PDF);
    return { number: r.number, url: await this.storage.privateReadUrl(r.key, fileName(r.number)) };
  }

  /** The PDF for an email (worker); null when that payment wasn't made. */
  async attachment({ bookingId, seq }: NonNullable<EmailJob['receipt']>): Promise<MailAttachment | null> {
    const r = await this.load(bookingId, seq);
    if (!r) return null;
    const content = await renderReceipt(r);
    if (!(await this.storage.existsPrivate(r.key))) await this.storage.putPrivate(r.key, content, PDF);
    return { filename: fileName(r.number), content, contentType: PDF };
  }

  /** The receipt with its refunds so far. `key` changes with each refund, so a stored PDF is never out of date. */
  private async load(bookingId: string, seq: number): Promise<(ReceiptPdf & { key: string }) | null> {
    const row = (await this.find(bookingId, seq)) ?? (await this.backfill(bookingId, seq));
    if (!row) return null;
    const { receipt: r, pay } = row;
    const refund = pay.refundedAmount > 0 ? { amount: pay.refundedAmount, at: pay.refundedAt ?? pay.updatedAt } : null;
    const version = refund ? `${refund.amount}-${refund.at.getTime()}` : 'paid';
    return { number: `${r.details.ref}-${r.seq}`, details: r.details, refund, key: `receipts/${pay.id}/${version}.pdf` };
  }

  private async find(bookingId: string, seq: number) {
    const [row] = await this.db
      .select({ receipt: receipts, pay: payments })
      .from(receipts)
      .innerJoin(payments, eq(payments.id, receipts.paymentId))
      .where(and(eq(receipts.bookingId, bookingId), eq(receipts.seq, seq)))
      .limit(1);
    return row;
  }

  /** For payments made before receipts existed: made on first use. */
  private async backfill(bookingId: string, seq: number) {
    const [pay] = await this.db
      .select({ id: payments.id })
      .from(payments)
      .leftJoin(rentPayments, eq(rentPayments.id, payments.rentPaymentId))
      .where(and(eq(payments.bookingId, bookingId), isNotNull(payments.paidAt), seq === 1 ? isNull(payments.rentPaymentId) : eq(rentPayments.seq, seq)))
      .orderBy(asc(payments.paidAt))
      .limit(1);
    if (!pay) return undefined;
    await this.record(this.db, pay.id);
    return this.find(bookingId, seq);
  }

  private isTest(provider: string): boolean {
    return provider !== 'stripe' || !/^(sk|rk)_live_/.test(this.env.STRIPE_SECRET_KEY ?? '');
  }
}
