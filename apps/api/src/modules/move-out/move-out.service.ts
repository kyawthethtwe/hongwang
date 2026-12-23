import {
  depositItemsTotal,
  disputeRef,
  extensionAskBy,
  leaveWindow,
  todayInBangkok,
  type DepositDto,
  type DisputeDepositInput,
  type DisputeUploadInput,
  type GiveNoticeInput,
  type MoveOutDto,
  type SendDepositItemsInput,
  type StayLongerInput,
  type UploadTarget,
} from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq } from 'drizzle-orm';
import { AbilityFactory, assertCan, sub } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { iso } from '../../common/mappers';
import { InjectDb, type Database } from '../../database/database.module';
import { bookings, depositSettlements, disputes, rentPayments, stayExtensions } from '../../database/schema';
import { StorageService } from '../../infra/storage/storage.service';
import type { BookingRow } from '../bookings/booking-transitions';
import { Deposits } from './deposits.service';
import { itemPhotoPrefix, toDepositItems } from './move-out-core';
import { canChangeEnd, paidUntilOf, StayDates } from './stay-dates.service';

/** Owner: Bookings & Payments module. The move-out routes (packages/shared/src/schemas/move-out.ts). */
@Injectable()
export class MoveOutService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly storage: StorageService,
    private readonly dates: StayDates,
    private readonly deposits: Deposits,
  ) {}

  async view(user: AuthUser, bookingId: string, now = new Date()): Promise<MoveOutDto> {
    const b = await this.readable(user, bookingId);
    const today = todayInBangkok(now);
    const [extension] = await this.db
      .select()
      .from(stayExtensions)
      .where(eq(stayExtensions.bookingId, b.id))
      .orderBy(desc(stayExtensions.createdAt))
      .limit(1);

    let leave: MoveOutDto['leave'] = null;
    let longer: MoveOutDto['longer'] = null;
    if (user.id === b.guestId && canChangeEnd(b, today)) {
      const rows = await this.db.select().from(rentPayments).where(eq(rentPayments.bookingId, b.id)).orderBy(asc(rentPayments.seq));
      const paidUntil = paidUntilOf(b, rows);
      const w = leaveWindow({ checkOut: b.checkOut, paidUntil }, today);
      leave = w && { ...w, paidUntil };
      const askBy = extensionAskBy(b.checkOut);
      if (today <= askBy && extension?.status !== 'pending') {
        const options = await this.dates.longerOptions(this.db, b, now);
        longer = options.length ? { askBy, options } : null;
      }
    }
    return {
      bookingId: b.id,
      checkOut: b.checkOut,
      noticeGivenOn: b.noticeGivenOn,
      leave,
      longer,
      extension: extension
        ? {
            id: extension.id,
            status: extension.status,
            months: extension.months,
            until: extension.newCheckOut,
            expiresAt: extension.expiresAt.toISOString(),
            createdAt: extension.createdAt.toISOString(),
          }
        : null,
      deposit: await this.depositDto(b),
    };
  }

  // ---------------------------------------------------------------- guest

  async giveNotice(user: AuthUser, bookingId: string, input: GiveNoticeInput, now = new Date()) {
    const b = await this.guestStay(user, bookingId);
    await this.dates.giveNotice(user.id, b.id, input.moveOut, now);
    return this.view(user, b.id, now);
  }

  async askLonger(user: AuthUser, bookingId: string, input: StayLongerInput, now = new Date()) {
    const b = await this.guestStay(user, bookingId);
    await this.dates.ask(b.id, input.months, now);
    return this.view(user, b.id, now);
  }

  async agreeDeposit(user: AuthUser, bookingId: string, now = new Date()) {
    const b = await this.guestStay(user, bookingId);
    await this.deposits.agree(b, now);
    return this.view(user, b.id, now);
  }

  async disputeDeposit(user: AuthUser, bookingId: string, input: DisputeDepositInput, now = new Date()) {
    const b = await this.guestStay(user, bookingId);
    assertCan(this.abilities.for(user), 'create', 'Dispute', { guestId: b.guestId, hostId: b.hostId });
    await this.deposits.dispute(b, input.message, now);
    return this.view(user, b.id, now);
  }

  // ---------------------------------------------------------------- host

  async acceptLonger(user: AuthUser, bookingId: string, now = new Date()) {
    const b = await this.hostStay(user, bookingId);
    await this.dates.accept(user.id, b.id, now);
    return this.view(user, b.id, now);
  }

  async declineLonger(user: AuthUser, bookingId: string, now = new Date()) {
    const b = await this.hostStay(user, bookingId);
    await this.dates.decline(b.id, now);
    return this.view(user, b.id, now);
  }

  /** A private upload link for one photo of a damage item, while the host can still send items. */
  async uploadTarget(user: AuthUser, bookingId: string, input: DisputeUploadInput): Promise<UploadTarget> {
    const b = await this.hostStay(user, bookingId);
    const [s] = await this.db.select({ status: depositSettlements.status }).from(depositSettlements).where(eq(depositSettlements.bookingId, b.id)).limit(1);
    if (s?.status !== 'open') throw conflict('You can’t add damage items to this stay now.');
    const key = this.storage.newKey(itemPhotoPrefix(b.id, user.id), input.contentType);
    return this.storage.createPrivateUploadTarget(key, input.contentType, input.size);
  }

  async sendItems(user: AuthUser, bookingId: string, input: SendDepositItemsInput, now = new Date()) {
    const b = await this.hostStay(user, bookingId);
    for (const [i, item] of input.items.entries()) {
      for (const key of item.photoKeys) {
        if (!key.startsWith(itemPhotoPrefix(b.id, user.id)) || !(await this.storage.existsPrivate(key))) {
          throw badRequest('We couldn’t find one of your photos. Add it again.', [{ path: ['items', i, 'photoKeys'], message: 'Not uploaded' }]);
        }
      }
    }
    await this.deposits.sendItems(b, input.items, now);
    return this.view(user, b.id, now);
  }

  // ---------------------------------------------------------------- helpers

  private async depositDto(b: BookingRow): Promise<DepositDto | null> {
    if (b.deposit === 0 || (b.status !== 'confirmed' && b.status !== 'completed')) return null;
    const [s] = await this.db.select().from(depositSettlements).where(eq(depositSettlements.bookingId, b.id)).limit(1);
    const { usedForRent, left } = await this.deposits.balance(this.db, b);
    const [d] =
      s?.answer === 'disputed'
        ? await this.db
            .select()
            .from(disputes)
            .where(and(eq(disputes.bookingId, b.id), eq(disputes.source, 'deposit')))
            .orderBy(desc(disputes.createdAt))
            .limit(1)
        : [];
    return {
      held: b.deposit,
      usedForRent,
      left: s?.status === 'settled' ? (s.kept ?? 0) + (s.refunded ?? 0) : left,
      status: s?.status ?? 'held',
      sendBy: s?.sendBy ?? null,
      respondBy: s?.respondBy ?? null,
      sentAt: iso(s?.sentAt ?? null),
      items: await toDepositItems(this.storage, s?.items ?? []),
      itemsTotal: depositItemsTotal(s?.items ?? []),
      answer: s?.answer ?? null,
      kept: s?.kept ?? null,
      refunded: s?.refunded ?? null,
      settledAt: iso(s?.settledAt ?? null),
      dispute: d ? { ref: disputeRef(d.number), message: d.description, note: d.note } : null,
    };
  }

  /** A monthly booking the caller can read (guest, host or admin). */
  private async readable(user: AuthUser, bookingId: string): Promise<BookingRow> {
    const [b] = await this.db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
    if (!b || b.stayType !== 'monthly' || !this.abilities.for(user).can('read', sub('Booking', b))) throw notFound('Booking');
    return b;
  }

  private async guestStay(user: AuthUser, bookingId: string): Promise<BookingRow> {
    const b = await this.readable(user, bookingId);
    assertCan(this.abilities.for(user), 'pay', 'Booking', b);
    if (b.guestId !== user.id) throw forbidden('Only the guest can do this');
    return b;
  }

  private async hostStay(user: AuthUser, bookingId: string): Promise<BookingRow> {
    const b = await this.readable(user, bookingId);
    assertCan(this.abilities.for(user), 'approve', 'Booking', b);
    if (b.hostId !== user.id) throw forbidden('Only the host can do this');
    return b;
  }
}
