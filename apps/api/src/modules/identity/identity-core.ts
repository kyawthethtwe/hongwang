import {
  IDENTITY_REJECT_REASON_HOST_TEXT,
  type HostIdDocument,
  type IdentityFileKind,
  type IdentityStatusDto,
  type IsoDate,
  type KycStatus,
  type ReviewCheckDto,
} from '@hongwang/shared';
import { createHmac } from 'node:crypto';
import type { kycSubmissions } from '../../database/schema';

export type KycSubmissionRow = typeof kycSubmissions.$inferSelect;

/** Keyed hash of a normalized document number: equal numbers match, the number itself isn't stored. */
export function hashDocumentNumber(secret: string, type: HostIdDocument, normalized: string): string {
  return createHmac('sha256', secret).update(`${type}:${normalized}`).digest('hex');
}

/** Storage keys: kyc/<userId>/<kind>/<uuid>.<ext>, in private storage. */
export const identityKeyPrefix = (userId: string, kind: IdentityFileKind) => `kyc/${userId}/${kind}/`;

const words = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Every word of the account's first and last name appears in the name on the document. */
export function nameMatches(legalName: string, firstName: string, lastName: string): boolean {
  const onDocument = new Set(words(legalName));
  const needed = [...words(firstName), ...words(lastName)];
  return needed.length > 0 && needed.every((w) => onDocument.has(w));
}

const monthYear = (d: IsoDate) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The automatic checks in the admin detail (design D1). */
export function identityChecks(s: {
  documentType: HostIdDocument;
  legalName: string;
  expiresOn: IsoDate;
  account: { firstName: string; lastName: string };
  today: IsoDate;
  /** Other accounts that sent the same document number. */
  sameDocument: { name: string; suspended: boolean }[];
}): ReviewCheckDto[] {
  const doc = s.documentType === 'passport' ? 'passport' : 'ID';
  const accountName = `${s.account.firstName} ${s.account.lastName}`.trim();
  const suspended = s.sameDocument.find((o) => o.suspended);
  return [
    nameMatches(s.legalName, s.account.firstName, s.account.lastName)
      ? { tone: 'ok', label: `Name on ${doc} matches the account` }
      : { tone: 'warn', label: `Name on ${doc} (${s.legalName}) doesn’t match the account (${accountName})` },
    s.expiresOn > s.today
      ? { tone: 'ok', label: `Not expired (valid until ${monthYear(s.expiresOn)})` }
      : { tone: 'bad', label: `Expired (${monthYear(s.expiresOn)})` },
    suspended
      ? { tone: 'bad', label: `Same ${doc} number was used on a suspended account (${suspended.name})` }
      : s.sameDocument.length
        ? { tone: 'warn', label: `Same ${doc} number is on another account (${s.sameDocument.map((o) => o.name).join(', ')})` }
        : { tone: 'ok', label: 'Not used on another account' },
    { tone: 'warn', label: `Compare the selfie with the ${doc} photo yourself` },
  ];
}

/** "Joined Dec 9 · 1 draft listing · Phone verified" */
export function accountSummary(joinedAt: Date, listingStatuses: string[], phoneVerified: boolean, now = new Date()): string {
  const sameYear = joinedAt.getUTCFullYear() === now.getUTCFullYear();
  const joined = joinedAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'Asia/Bangkok' });
  const count = (status: string) => listingStatuses.filter((s) => s === status).length;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const listings = [
    count('published') && plural(count('published'), 'live listing', 'live listings'),
    count('in_review') && plural(count('in_review'), 'listing waiting for review', 'listings waiting for review'),
    count('draft') && plural(count('draft'), 'draft listing', 'draft listings'),
  ].filter(Boolean);
  return [`Joined ${joined}`, ...(listings.length ? listings : ['No listings yet']), phoneVerified ? 'Phone verified' : 'Phone not verified'].join(' · ');
}

export function toStatusDto(kycStatus: KycStatus, latest: KycSubmissionRow | undefined): IdentityStatusDto {
  return {
    kycStatus,
    latest: latest
      ? {
          id: latest.id,
          documentType: latest.documentType,
          status: latest.status,
          submittedAt: latest.createdAt.toISOString(),
          reviewedAt: latest.reviewedAt?.toISOString() ?? null,
          rejectReason: latest.rejectReason ? IDENTITY_REJECT_REASON_HOST_TEXT[latest.rejectReason] : null,
          // A fraud note is for the trust team only.
          message: latest.rejectReason === 'fraud' ? null : latest.reviewerMessage,
        }
      : null,
    canSubmit: kycStatus !== 'verified' && latest?.status !== 'pending' && latest?.rejectReason !== 'fraud',
  };
}
