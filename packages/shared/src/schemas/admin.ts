import { z } from 'zod';
import type { IsoDate } from '../dates';
import type { BookingStatus, KycStatus, ListingStatus, PropertyType, RoomType } from '../enums';
import type { Satang } from '../money';

/**
 * Admin console contract (design D1). Owner: Admin module. Admins only (CASL `moderate`); every
 * action writes an audit log row in the same transaction.
 *
 *   GET  /admin/summary                        -                    -> AdminSummaryDto
 *   GET  /admin/listings                       -                    -> AdminListingQueueItemDto[]  (in review, oldest first)
 *   GET  /admin/listings/:id                   -                    -> AdminListingDetailDto
 *   POST /admin/listings/:id/publish           -                    -> AdminListingDetailDto
 *   POST /admin/listings/:id/request-changes   RequestChangesInput  -> AdminListingDetailDto
 *   GET  /admin/users                          AdminUsersQuery      -> AdminUserDto[]
 *   GET  /admin/users/:id                      -                    -> AdminUserDetailDto
 *   POST /admin/users/:id/suspend              SuspendUserInput     -> AdminUserDto
 *   POST /admin/users/:id/unsuspend            -                    -> AdminUserDto
 *   GET  /admin/reports                        -                    -> AdminReportDto[]     (open first)
 *   GET  /admin/reports/:threadId              -                    -> AdminReportDetailDto
 *   POST /admin/reports/:threadId/resolve      ResolveReportInput   -> AdminReportDto
 *   GET  /admin/audit                          AuditQuery           -> Page<AuditEntryDto>  (newest first)
 *   /admin/identity/*: identity checks, in schemas/identity.ts
 *   /admin/payouts/*, /admin/payout-accounts/*: payouts, in schemas/payouts.ts
 *   /admin/queues: the Bull Board dashboard (HTML, admins only)
 *
 * Errors: 403 FORBIDDEN (not an admin, or acting on an admin), 409 INVALID_TRANSITION.
 */

export const requestChangesInputSchema = z.object({ message: z.string().trim().min(1, 'Tell the host what to fix').max(1000) });
export type RequestChangesInput = z.infer<typeof requestChangesInputSchema>;

export const suspendUserInputSchema = z.object({ reason: z.string().trim().min(1, 'Give a reason').max(300) });
export type SuspendUserInput = z.infer<typeof suspendUserInputSchema>;

export const resolveReportInputSchema = z.object({ note: z.string().trim().min(1, 'Say what you did').max(500) });
export type ResolveReportInput = z.infer<typeof resolveReportInputSchema>;

/** Name, email, phone or booking ref; empty lists the newest accounts. */
export const adminUsersQuerySchema = z.object({ q: z.string().trim().max(100).optional() });
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;

export const auditQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type AuditQuery = z.input<typeof auditQuerySchema>;

export const AUDIT_ACTIONS = [
  'listing.publish',
  'listing.request_changes',
  'user.suspend',
  'user.unsuspend',
  'report.resolve',
  'review.hide',
  'identity.approve',
  'identity.reject',
  'payout.mark_paid',
  'payout.mark_failed',
  'payout.retry',
  'payout_account.verify',
  'payout_account.reject',
  'dispute.decide',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  'listing.publish': 'Published listing',
  'listing.request_changes': 'Requested listing changes',
  'user.suspend': 'Suspended user',
  'user.unsuspend': 'Reinstated user',
  'report.resolve': 'Resolved report',
  'review.hide': 'Hid review',
  'identity.approve': 'Approved identity',
  'identity.reject': 'Rejected identity',
  'payout.mark_paid': 'Marked payout paid',
  'payout.mark_failed': 'Marked payout failed',
  'payout.retry': 'Retried payout',
  'payout_account.verify': 'Verified bank account',
  'payout_account.reject': 'Rejected bank account',
  'dispute.decide': 'Decided dispute',
};

export const AUDIT_TARGET_TYPES = ['listing', 'user', 'thread', 'review', 'payout', 'dispute'] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

export interface AdminSummaryDto {
  identityChecks: number;
  listingsInReview: number;
  openReports: number;
  /** Released payouts waiting for a bank transfer. */
  payoutsToSend: number;
  payoutAccountsToCheck: number;
  openDisputes: number;
}

export interface AdminPersonDto {
  id: string;
  /** "Ploy K." */
  name: string;
}

export interface AdminListingQueueItemDto {
  id: string;
  title: string;
  status: ListingStatus;
  host: AdminPersonDto & { kycStatus: KycStatus };
  submittedAt: string | null;
  /** Contact details found in the title, description or house rules. */
  contactFlags: number;
  /** Sent back once before (changes were requested). */
  resubmitted: boolean;
}

/** A contact detail found by maskContacts, as a range in one text field. */
export interface ContactFlagDto {
  field: 'title' | 'description' | 'houseRules';
  start: number;
  end: number;
}

export interface ReviewCheckDto {
  tone: 'ok' | 'warn' | 'bad';
  label: string;
}

export interface AdminListingDetailDto {
  id: string;
  title: string;
  status: ListingStatus;
  description: string;
  houseRulesNote: string;
  roomType: RoomType;
  propertyType: PropertyType;
  area: string;
  district: string;
  basePrice: Satang;
  maxGuests: number;
  photos: { url: string; caption: string | null }[];
  host: AdminPersonDto & { email: string | null; kycStatus: KycStatus; joinedAt: string };
  submittedAt: string | null;
  /** The message sent with the last "request changes". */
  reviewNote: string | null;
  /** What the admin saw at the last review, to compare with this submission. */
  previous: { title: string; description: string; reviewedAt: string } | null;
  contactFlags: ContactFlagDto[];
  checks: ReviewCheckDto[];
  /** Why Publish is disabled, or null. */
  blockedReason: string | null;
}

export interface AdminUserDto extends AdminPersonDto {
  email: string | null;
  phone: string | null;
  roles: ('guest' | 'host' | 'admin')[];
  kycStatus: KycStatus;
  status: 'active' | 'suspended' | 'deleted';
  suspendedAt: string | null;
  suspendedReason: string | null;
  joinedAt: string;
}

export interface AdminUserDetailDto extends AdminUserDto {
  listings: { id: string; title: string; status: ListingStatus }[];
  bookings: { id: string; ref: string; status: BookingStatus; role: 'guest' | 'host'; listingTitle: string; checkIn: IsoDate; checkOut: IsoDate }[];
}

export interface AdminReportDto {
  threadId: string;
  listing: { id: string; title: string };
  guest: AdminPersonDto;
  host: AdminPersonDto;
  reportedBy: AdminPersonDto;
  reason: string;
  reportedAt: string;
  resolvedAt: string | null;
  resolvedBy: AdminPersonDto | null;
  resolution: string | null;
}

export interface AdminReportDetailDto extends AdminReportDto {
  /** Original text: admins see what was written, including masked contact details. */
  messages: { id: string; sender: 'guest' | 'host'; body: string; hadContact: boolean; createdAt: string }[];
}

export interface AuditEntryDto {
  id: string;
  admin: AdminPersonDto;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  /** Title, name or ref at the time of the action. */
  targetLabel: string;
  note: string | null;
  createdAt: string;
}
