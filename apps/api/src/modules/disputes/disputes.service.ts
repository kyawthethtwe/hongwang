import { type BookingDto, type DisputeUploadInput, type OpenDisputeInput, type UploadTarget } from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AbilityFactory, assertCan, sub } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { badRequest, conflict, notFound } from '../../common/errors';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { bookings, disputes, listings, payouts } from '../../database/schema';
import { StorageService } from '../../infra/storage/storage.service';
import { BookingReadService } from '../bookings/booking-read.service';
import type { BookingRow } from '../bookings/booking-transitions';
import { PayoutLedger } from '../payouts/payout-ledger.service';
import { isStayPayout } from '../payouts/payouts-core';
import { DisputeEmails } from './dispute-emails.service';
import { disputePhotoPrefix, reportWindowFor } from './disputes-core';

/** Owner: Disputes module. The guest's "Report a problem" (design B2): opens a dispute and holds the payout. */
@Injectable()
export class DisputesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly storage: StorageService,
    private readonly ledger: PayoutLedger,
    private readonly read: BookingReadService,
    private readonly emails: DisputeEmails,
  ) {}

  /** A private upload link for one evidence photo. */
  async uploadTarget(user: AuthUser, bookingId: string, input: DisputeUploadInput, now = new Date()): Promise<UploadTarget> {
    const b = await this.reportable(this.db, user, bookingId, now);
    const key = this.storage.newKey(disputePhotoPrefix(b.id, user.id), input.contentType);
    return this.storage.createPrivateUploadTarget(key, input.contentType, input.size);
  }

  async open(user: AuthUser, bookingId: string, input: OpenDisputeInput, now = new Date()): Promise<BookingDto> {
    const photoKeys = input.photoKeys ?? [];
    for (const [i, key] of photoKeys.entries()) {
      if (!key.startsWith(disputePhotoPrefix(bookingId, user.id)) || !(await this.storage.existsPrivate(key))) {
        throw badRequest('We couldn’t find one of your photos. Add it again.', [{ path: ['photoKeys', i], message: 'Not uploaded' }]);
      }
    }
    const id = await this.db.transaction(async (tx) => {
      // Locked, so a second report or a cancellation can't slip in.
      await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, bookingId)).for('update');
      const b = await this.reportable(tx, user, bookingId, now);
      const [row] = await tx
        .insert(disputes)
        .values({ bookingId: b.id, source: 'guest', openedById: user.id, reason: input.reason, description: input.description, photoKeys, createdAt: now })
        .onConflictDoNothing()
        .returning({ id: disputes.id });
      if (!row) throw conflict('You already reported a problem with this stay.');
      await this.ledger.hold(tx, b.id, now);
      return row.id;
    });
    await this.emails.opened(id);
    const dto = await this.read.findDto(bookingId, user);
    if (!dto) throw notFound('Booking');
    return dto;
  }

  /** The guest's paid stay, inside the report window (409 otherwise). */
  private async reportable(db: DbOrTx, user: AuthUser, bookingId: string, now: Date): Promise<BookingRow> {
    const [r] = await db
      .select({
        b: bookings,
        checkInFrom: listings.checkInFrom,
        payoutStatus: payouts.status,
        disputed: sql<boolean>`EXISTS (SELECT 1 FROM ${disputes} WHERE ${disputes.bookingId} = ${bookings.id})`,
      })
      .from(bookings)
      .innerJoin(listings, eq(listings.id, bookings.listingId))
      .leftJoin(payouts, and(eq(payouts.bookingId, bookings.id), isStayPayout(payouts)))
      .where(eq(bookings.id, bookingId))
      .limit(1);
    const ability = this.abilities.for(user);
    if (!r || !ability.can('read', sub('Booking', r.b))) throw notFound('Booking');
    assertCan(ability, 'create', 'Dispute', { guestId: r.b.guestId, hostId: r.b.hostId }, 'Only the guest can report a problem with a stay.');
    if (r.disputed) throw conflict('You already reported a problem with this stay.');
    const w = reportWindowFor(
      { status: r.b.status, checkIn: r.b.checkIn, checkInFrom: r.checkInFrom, paid: !!r.b.confirmedAt, payoutStatus: r.payoutStatus, hasDispute: false },
      now,
    );
    if (!w) throw conflict('Problems can be reported from check-in until 24 hours after it. For anything else, message us from your trip.');
    if (now < new Date(w.opensAt)) throw conflict('You can report a problem from your check-in day.');
    return r.b;
  }
}
