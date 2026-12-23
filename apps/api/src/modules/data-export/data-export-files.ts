import { stringify } from 'csv-stringify/sync';
import { and, asc, desc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { strToU8, zipSync } from 'fflate';
import { shortName } from '../../common/mappers';
import type { DbOrTx } from '../../database/database.module';
import { bookings, listings, messages, messageThreads, payments, payouts, reviews, users } from '../../database/schema';
import { visibleBody } from '../messages/messages-sql';
import { csvBaht, selectPayouts, toHostPayoutDto } from '../payouts/payouts-core';

export type CsvFiles = Record<string, { columns: string[]; rows: (string | number)[][] }>;

const bangkok = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok', dateStyle: 'short', timeStyle: 'short' });
/** '2026-12-23 14:05' in Bangkok time. */
const when = (d: Date | null) => (d ? bangkok.format(d) : '');
const words = (s: string | null) => (s ?? '').replaceAll('_', ' ');
const yesNo = (v: boolean) => (v ? 'yes' : 'no');

const guest = alias(users, 'export_guest');
const host = alias(users, 'export_host');

// The user's own data as spreadsheets. Never passwords, bank numbers, ID photos or anyone else's email.
// Messages read as in the inbox, so hidden contact details stay hidden.
export async function collectUserData(db: DbOrTx, user: typeof users.$inferSelect): Promise<CsvFiles> {
  const mine = await db
    .select({
      b: bookings,
      title: listings.title,
      area: listings.area,
      guestFirst: guest.firstName,
      guestLast: guest.lastName,
      hostFirst: host.firstName,
      hostLast: host.lastName,
    })
    .from(bookings)
    .innerJoin(listings, eq(listings.id, bookings.listingId))
    .innerJoin(guest, eq(guest.id, bookings.guestId))
    .innerJoin(host, eq(host.id, bookings.hostId))
    .where(or(eq(bookings.guestId, user.id), eq(bookings.hostId, user.id)))
    .orderBy(desc(bookings.createdAt));

  const paid = await db
    .select({ p: payments, ref: bookings.ref })
    .from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .where(and(eq(bookings.guestId, user.id), isNotNull(payments.paidAt)))
    .orderBy(desc(payments.paidAt));

  const talk = await db
    .select({
      m: messages,
      hostId: messageThreads.hostId,
      title: listings.title,
      guest: { firstName: guest.firstName, lastName: guest.lastName, deletedAt: guest.deletedAt },
      host: { firstName: host.firstName, lastName: host.lastName, deletedAt: host.deletedAt },
      // As contactUnlocked(): a confirmed booking shows contact details.
      unlocked: sql<boolean>`EXISTS (SELECT 1 FROM bookings ub WHERE ub.listing_id = ${messageThreads.listingId}
        AND ub.guest_id = ${messageThreads.guestId} AND ub.confirmed_at IS NOT NULL)`,
    })
    .from(messages)
    .innerJoin(messageThreads, eq(messageThreads.id, messages.threadId))
    .innerJoin(listings, eq(listings.id, messageThreads.listingId))
    .innerJoin(guest, eq(guest.id, messageThreads.guestId))
    .innerJoin(host, eq(host.id, messageThreads.hostId))
    .where(or(eq(messageThreads.guestId, user.id), eq(messageThreads.hostId, user.id)))
    .orderBy(asc(messages.threadId), asc(messages.createdAt));

  const written = await db
    .select({ r: reviews, ref: bookings.ref, title: listings.title })
    .from(reviews)
    .innerJoin(bookings, eq(bookings.id, reviews.bookingId))
    .innerJoin(listings, eq(listings.id, reviews.listingId))
    .where(
      or(
        and(eq(reviews.authorId, user.id), isNotNull(reviews.submittedAt)),
        and(eq(reviews.subjectId, user.id), isNotNull(reviews.publishedAt), isNull(reviews.hiddenAt)),
      ),
    )
    .orderBy(desc(reviews.submittedAt));

  const files: CsvFiles = {
    'profile.csv': {
      columns: ['Field', 'Value'],
      rows: [
        ['First name', user.firstName],
        ['Last name', user.lastName],
        ['Email', user.email ?? ''],
        ['Email confirmed', yesNo(!!user.emailVerifiedAt)],
        ['About', user.about ?? ''],
        ['Identity check', user.kycStatus === 'none' ? 'not started' : words(user.kycStatus)],
        ['Google connected', yesNo(!!user.googleId)],
        ['Joined', when(user.createdAt)],
      ],
    },
    'bookings.csv': {
      columns: ['Booking', 'You were the', 'Other person', 'Room', 'Area', 'Status', 'Stay', 'Check-in', 'Check-out', 'Nights', 'Guests', 'Total (THB)', 'Refunded (THB)', 'Message', 'Booked at'],
      rows: mine.map(({ b, ...r }) => {
        const asGuest = b.guestId === user.id;
        return [
          b.ref,
          asGuest ? 'guest' : 'host',
          asGuest ? shortName(r.hostFirst, r.hostLast) : shortName(r.guestFirst, r.guestLast),
          r.title,
          r.area,
          words(b.status),
          b.stayType,
          b.checkIn,
          b.checkOut,
          b.nights,
          b.guests,
          csvBaht(b.total),
          b.refundAmount ? csvBaht(b.refundAmount) : '',
          b.message ?? '',
          when(b.createdAt),
        ];
      }),
    },
    'payments.csv': {
      columns: ['Booking', 'Paid at', 'Amount (THB)', 'Refunded (THB)', 'Paid with', 'Status'],
      rows: paid.map(({ p, ref }) => [ref, when(p.paidAt), csvBaht(p.amount), p.refundedAmount ? csvBaht(p.refundedAmount) : '', [words(p.method), p.last4 && `ending ${p.last4}`].filter(Boolean).join(' '), words(p.status)]),
    },
    'messages.csv': {
      columns: ['Room', 'With', 'From', 'Sent at', 'Message'],
      rows: talk.map(({ m, ...r }) => {
        const them = r.hostId === user.id ? r.guest : r.host;
        const other = them.deletedAt ? 'Deleted user' : shortName(them.firstName, them.lastName);
        return [r.title, other, m.senderId === user.id ? 'you' : other, when(m.createdAt), visibleBody(m, r.unlocked)];
      }),
    },
    'reviews.csv': {
      columns: ['Booking', 'Room', 'Written by', 'Rating', 'Review', 'Private note', 'Sent at'],
      rows: written.map(({ r, ref, title }) => [ref, title, r.authorId === user.id ? 'you' : r.authorRole, r.rating ?? '', r.publicText, r.privateNote, when(r.submittedAt)]),
    },
  };

  const rooms = await db.select().from(listings).where(eq(listings.hostId, user.id)).orderBy(asc(listings.createdAt));
  if (!rooms.length) return files;
  const sent = await selectPayouts(db)
    .where(eq(payouts.hostId, user.id))
    .orderBy(desc(bookings.checkIn));
  files['listings.csv'] = {
    columns: ['Room', 'Status', 'Description', 'Address', 'Area', 'Price per night (THB)', 'Cleaning fee (THB)', 'Price per month (THB)', 'Created at'],
    rows: rooms.map((l) => [
      l.title,
      l.deletedAt ? 'removed' : words(l.status),
      l.description,
      [l.addressLine, l.subdistrict, l.district, l.province, l.postcode].filter(Boolean).join(', '),
      l.area,
      csvBaht(l.basePrice),
      csvBaht(l.cleaningFee),
      l.monthlyEnabled ? csvBaht(l.monthlyPrice) : '',
      when(l.createdAt),
    ]),
  };
  files['payouts.csv'] = {
    columns: ['Booking', 'Room', 'Status', 'Earned (THB)', 'Fees taken off (THB)', 'Sent (THB)', 'Paid at', 'Reference'],
    rows: sent.map(toHostPayoutDto).map((p) => [p.booking.ref, p.booking.listingTitle, words(p.status), csvBaht(p.amount), csvBaht(p.deducted), csvBaht(p.net), p.paidAt ? when(new Date(p.paidAt)) : '', p.reference ?? '']),
  };
  return files;
}

/** One ZIP with a CSV per kind of data. The BOM makes Excel read Thai text; text that looks like a formula is kept as text. */
export function zipCsvFiles(files: CsvFiles): Buffer {
  const entries = Object.entries(files).map(([name, { columns, rows }]) => [
    name,
    strToU8(stringify([columns, ...rows], { bom: true, escape_formulas: true, record_delimiter: 'windows' })),
  ]);
  return Buffer.from(zipSync(Object.fromEntries(entries) as Record<string, Uint8Array>));
}
