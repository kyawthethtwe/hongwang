import { disputeRef, disputeWindow, type BookingDisputeDto } from '@hongwang/shared';
import { iso } from '../../common/mappers';
import type { disputes } from '../../database/schema';

export type DisputeRow = typeof disputes.$inferSelect;

export function toBookingDisputeDto(d: DisputeRow): BookingDisputeDto {
  return {
    id: d.id,
    ref: disputeRef(d.number),
    source: d.source,
    status: d.status,
    reason: d.reason,
    description: d.description,
    photoCount: d.photoKeys.length,
    openedAt: d.createdAt.toISOString(),
    decision: d.decision,
    refundAmount: d.refundAmount,
    note: d.note,
    decidedAt: iso(d.decidedAt),
  };
}

/** When the guest may still report a problem with this stay, or null (not paid, closed, already reported). */
export function reportWindowFor(
  b: { status: string; checkIn: string; checkInFrom: string; paid: boolean; payoutStatus: string | null; hasDispute: boolean },
  now: Date,
): { opensAt: string; closesAt: string } | null {
  if (!b.paid || b.hasDispute || (b.status !== 'confirmed' && b.status !== 'completed')) return null;
  if (b.payoutStatus !== null && b.payoutStatus !== 'scheduled') return null;
  const w = disputeWindow(b.checkIn, b.checkInFrom);
  return now < w.closesAt ? { opensAt: w.opensAt.toISOString(), closesAt: w.closesAt.toISOString() } : null;
}

/** Private storage prefix of one booking's evidence photos. */
export const disputePhotoPrefix = (bookingId: string, guestId: string) => `disputes/${bookingId}/${guestId}/`;
