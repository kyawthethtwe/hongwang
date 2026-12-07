import { z } from 'zod';
import type { IsoDate } from '../dates';
import type { KycStatus } from '../enums';
import type { AdminPersonDto, ReviewCheckDto } from './admin';
import { HOST_ID_DOCUMENTS, type HostIdDocument } from './host';

/**
 * Identity checks (KYC), M3. Owners: Identity module (host side), Admin module (review). Photos are private.
 *
 *   GET  /identity/me                 -                    -> IdentityStatusDto
 *   POST /identity/upload-url         IdentityUploadInput  -> UploadTarget (PUT the file, then send its key with the submission)
 *   POST /identity                    SubmitIdentityInput  -> IdentityStatusDto (kyc_status 'pending'; 409 while one is waiting)
 *
 *   GET  /admin/identity              -                    -> AdminIdentityQueueItemDto[] (waiting, oldest first; then recent decisions)
 *   GET  /admin/identity/:id          -                    -> AdminIdentityDetailDto
 *   POST /admin/identity/:id/approve  -                    -> AdminIdentityDetailDto (kyc_status 'verified', emails the host)
 *   POST /admin/identity/:id/reject   RejectIdentityInput  -> AdminIdentityDetailDto (kyc_status 'rejected', emails the host)
 */

export const IDENTITY_FILE_KINDS = ['front', 'back', 'selfie'] as const;
export type IdentityFileKind = (typeof IDENTITY_FILE_KINDS)[number];

/** Which photos each document needs, with their labels (design C1). */
export const IDENTITY_FILES: Record<HostIdDocument, { kind: IdentityFileKind; label: string; hint: string }[]> = {
  national_id: [
    { kind: 'front', label: 'Front of card', hint: 'JPG or PNG, up to 10 MB' },
    { kind: 'back', label: 'Back of card', hint: 'JPG or PNG, up to 10 MB' },
    { kind: 'selfie', label: 'Selfie holding the card', hint: 'Face and card both visible' },
  ],
  passport: [
    { kind: 'front', label: 'Photo page', hint: 'JPG or PNG, up to 10 MB' },
    { kind: 'selfie', label: 'Selfie holding your passport', hint: 'Face and passport both visible' },
  ],
};

export const IDENTITY_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IDENTITY_FILE_BYTES = 10 * 1024 * 1024;
export const IDENTITY_RETENTION_DAYS = 90;

export const identityUploadInputSchema = z.object({
  kind: z.enum(IDENTITY_FILE_KINDS),
  contentType: z.enum(IDENTITY_CONTENT_TYPES, 'Use a JPG, PNG or WebP photo'),
  size: z.number().int().positive().max(MAX_IDENTITY_FILE_BYTES, 'Photos can be up to 10 MB'),
});
export type IdentityUploadInput = z.infer<typeof identityUploadInputSchema>;

/** Spaces and dashes out, upper case: "1-1037-02071-81-1" -> "1103702071811". */
export function normalizeDocumentNumber(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

/** ID card number: 13 digits, the last one a mod-11 check digit. */
export function isValidIdCardNumber(digits: string): boolean {
  if (!/^\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(digits[12]);
}

export const submitIdentityInputSchema = z
  .object({
    documentType: z.enum(HOST_ID_DOCUMENTS),
    legalName: z.string().trim().min(2, 'Enter your name as it’s written on the document').max(120),
    documentNumber: z.string().trim().min(1, 'Enter the document number').max(40),
    expiresOn: z.iso.date('Enter the expiry date'),
    frontKey: z.string().min(1, 'Add the photo'),
    /** ID card only. */
    backKey: z.string().optional(),
    selfieKey: z.string().min(1, 'Add the selfie'),
  })
  .superRefine((v, ctx) => {
    const n = normalizeDocumentNumber(v.documentNumber);
    if (v.documentType === 'national_id' && !isValidIdCardNumber(n)) {
      ctx.addIssue({ code: 'custom', path: ['documentNumber'], message: 'An ID card number has 13 digits. Check it against your card.' });
    }
    if (v.documentType === 'passport' && !/^[A-Z0-9]{6,12}$/.test(n)) {
      ctx.addIssue({ code: 'custom', path: ['documentNumber'], message: 'Enter the passport number, 6 to 12 letters and digits' });
    }
    if (v.documentType === 'national_id' && !v.backKey) {
      ctx.addIssue({ code: 'custom', path: ['backKey'], message: 'Add the back of the card' });
    }
  });
export type SubmitIdentityInput = z.infer<typeof submitIdentityInputSchema>;

/** Reasons an admin can give (design D1). `fraud` isn't shown to the host and stops self-service retries. */
export const IDENTITY_REJECT_REASONS = ['blurry', 'name_mismatch', 'expired', 'selfie_mismatch', 'fraud'] as const;
export type IdentityRejectReason = (typeof IDENTITY_REJECT_REASONS)[number];

export const IDENTITY_REJECT_REASON_LABELS: Record<IdentityRejectReason, string> = {
  blurry: 'Photo is blurry or cropped',
  name_mismatch: 'Name doesn’t match the account',
  expired: 'Document has expired',
  selfie_mismatch: 'Selfie doesn’t match the ID',
  fraud: 'Suspected fraud: escalate',
};

/** What the host is told. */
export const IDENTITY_REJECT_REASON_HOST_TEXT: Record<IdentityRejectReason, string> = {
  blurry: 'A photo was blurry or cropped.',
  name_mismatch: 'The name on the document doesn’t match your account.',
  expired: 'The document has expired.',
  selfie_mismatch: 'We couldn’t match the selfie to the photo on the document.',
  fraud: 'We couldn’t verify these documents. Our trust team will contact you.',
};

export const rejectIdentityInputSchema = z.object({
  reason: z.enum(IDENTITY_REJECT_REASONS, 'Pick a reason'),
  message: z.string().trim().max(1000).optional(),
});
export type RejectIdentityInput = z.infer<typeof rejectIdentityInputSchema>;

export type IdentitySubmissionStatus = 'pending' | 'approved' | 'rejected';

export interface IdentityStatusDto {
  kycStatus: KycStatus;
  /** The latest submission, or null before the first one. */
  latest: {
    id: string;
    documentType: HostIdDocument;
    status: IdentitySubmissionStatus;
    submittedAt: string;
    reviewedAt: string | null;
    /** Host-facing text when rejected. */
    rejectReason: string | null;
    message: string | null;
  } | null;
  /** False after a fraud rejection: the trust team gets in touch instead. */
  canSubmit: boolean;
}

export interface AdminIdentityQueueItemDto {
  id: string;
  user: AdminPersonDto;
  documentType: HostIdDocument;
  status: IdentitySubmissionStatus;
  submittedAt: string;
  resubmitted: boolean;
}

export interface AdminIdentityDetailDto extends AdminIdentityQueueItemDto {
  /** "Joined Dec 9 · 1 draft listing · Phone verified" */
  account: string;
  kycStatus: KycStatus;
  legalName: string;
  documentLast4: string;
  expiresOn: IsoDate;
  /** 5-minute links; empty once the files are deleted. */
  files: { kind: IdentityFileKind; label: string; url: string }[];
  filesDeletedAt: string | null;
  /** The previous rejection, when this is a resubmission. */
  previous: { reason: IdentityRejectReason; message: string | null; reviewedAt: string } | null;
  checks: ReviewCheckDto[];
  rejectReason: IdentityRejectReason | null;
  message: string | null;
  reviewedBy: AdminPersonDto | null;
  reviewedAt: string | null;
}
