import { thaiBank, todayInBangkok, type AdminPayoutDto, type HostPayoutDto, type PayoutAccountDto, type Satang } from '@hongwang/shared';
import { stringify } from 'csv-stringify/sync';
import { and, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { iso, shortName } from '../../common/mappers';
import type { DbOrTx } from '../../database/database.module';
import { bookings, hostPayoutAccounts, listings, payouts, rentPayments, users } from '../../database/schema';

/** The stay's own payout; a monthly stay's later months and its deposit deductions have their own. */
export const isStayPayout = (p: Pick<typeof payouts, 'rentPaymentId' | 'depositSettlementId'>) =>
  and(isNull(p.rentPaymentId), isNull(p.depositSettlementId))!;

export type PayoutAccountRow = typeof hostPayoutAccounts.$inferSelect;

export function toPayoutAccountDto(a: PayoutAccountRow): PayoutAccountDto {
  return {
    bank: a.bank,
    bankName: thaiBank(a.bank).name,
    accountName: a.accountName,
    last4: a.accountLast4,
    status: a.status,
    rejectReason: a.rejectReason,
    updatedAt: a.updatedAt.toISOString(),
  };
}

const guest = alias(users, 'payout_guest');
const host = alias(users, 'payout_host');

/** Payouts with their booking, guest, host and the host's bank account. Add `.where()` and `.orderBy()`. */
export function selectPayouts(db: DbOrTx) {
  return db
    .select({
      p: payouts,
      booking: { id: bookings.id, ref: bookings.ref, checkIn: bookings.checkIn, checkOut: bookings.checkOut },
      rent: { seq: rentPayments.seq, start: rentPayments.periodStart, end: rentPayments.periodEnd },
      listingTitle: listings.title,
      guestFirst: guest.firstName,
      guestLast: guest.lastName,
      hostFirst: host.firstName,
      hostLast: host.lastName,
      hostEmail: host.email,
      account: { bank: hostPayoutAccounts.bank, last4: hostPayoutAccounts.accountLast4, status: hostPayoutAccounts.status },
    })
    .from(payouts)
    .innerJoin(bookings, eq(bookings.id, payouts.bookingId))
    .leftJoin(rentPayments, eq(rentPayments.id, payouts.rentPaymentId))
    .innerJoin(listings, eq(listings.id, bookings.listingId))
    .innerJoin(guest, eq(guest.id, bookings.guestId))
    .innerJoin(host, eq(host.id, payouts.hostId))
    .leftJoin(hostPayoutAccounts, eq(hostPayoutAccounts.userId, payouts.hostId));
}

export type PayoutListRow = Awaited<ReturnType<ReturnType<typeof selectPayouts>['execute']>>[number];

export function toHostPayoutDto(r: PayoutListRow): HostPayoutDto {
  const { p } = r;
  return {
    id: p.id,
    status: p.status,
    booking: { ...r.booking, listingTitle: r.listingTitle, guestName: shortName(r.guestFirst, r.guestLast) },
    rentMonth: r.rent?.seq ? { seq: r.rent.seq, start: r.rent.start, end: r.rent.end } : null,
    fromDeposit: !!p.depositSettlementId,
    amount: p.amount,
    deducted: p.deducted,
    net: p.amount - p.deducted,
    releaseAt: p.releaseAt.toISOString(),
    releasedAt: iso(p.releasedAt),
    paidAt: iso(p.paidAt),
    reference: p.reference,
    failureReason: p.failureReason,
  };
}

export function toAdminPayoutDto(r: PayoutListRow): AdminPayoutDto {
  return {
    ...toHostPayoutDto(r),
    host: { id: r.p.hostId, name: shortName(r.hostFirst, r.hostLast), email: r.hostEmail },
    account: r.account?.bank ? { bankName: thaiBank(r.account.bank).name, last4: r.account.last4, status: r.account.status } : null,
  };
}

/** Satang -> '3720.00' (spreadsheets and bank upload files want plain numbers). */
export const csvBaht = (s: Satang) => (s / 100).toFixed(2);

/** The host's Earnings export: every payout, newest first. */
export function earningsCsv(rows: HostPayoutDto[]): string {
  return stringify(
    rows.map((p) => [
      todayInBangkok(new Date(p.paidAt ?? p.releaseAt)),
      p.status,
      p.booking.ref,
      p.booking.guestName,
      p.booking.listingTitle,
      p.rentMonth?.start ?? p.booking.checkIn,
      p.rentMonth?.end ?? p.booking.checkOut,
      csvBaht(p.amount),
      csvBaht(p.deducted),
      csvBaht(p.net),
      p.reference ?? '',
    ]),
    { header: true, columns: ['Date', 'Status', 'Booking', 'Guest', 'Listing', 'Check-in', 'Check-out', 'Amount (THB)', 'Fees taken off (THB)', 'Sent (THB)', 'Reference'] },
  );
}
