import { z } from 'zod';
import type { IsoDate } from '../dates';
import { REVIEW_CATEGORIES, type ReviewCategory, type ReviewRole } from '../reviews';

/**
 * Reviews contract (design B4). Owner: Reviews module. Double-blind: neither side sees the other's
 * review until both have submitted or the window closes (14 days after check-out).
 *
 *   GET  /bookings/:id/review          -                    -> ReviewStateDto     (guest or host)
 *   PUT  /bookings/:id/review          SaveReviewInput      -> ReviewStateDto     (draft)
 *   POST /bookings/:id/review/submit   SubmitReviewInput    -> ReviewStateDto
 *   GET  /listings/:id/reviews         ListingReviewsQuery  -> ListingReviewsDto  (public)
 *   POST /reviews/:id/hide             HideReviewInput      -> 204                (admin)
 *
 * Errors: 409 REVIEW_CLOSED (not completed, window over, or already published), 404 NOT_FOUND.
 */

const stars = z.number().int().min(1).max(5);
const categoriesSchema = z.partialRecord(z.enum(REVIEW_CATEGORIES), stars);

export const saveReviewInputSchema = z.object({
  rating: stars.optional(),
  categories: categoriesSchema.optional(),
  publicText: z.string().trim().max(1000).optional(),
  privateNote: z.string().trim().max(1000).optional(),
});
export type SaveReviewInput = z.infer<typeof saveReviewInputSchema>;

/** Every category for the author's role is required (checked by the API). */
export const submitReviewInputSchema = z.object({
  rating: stars,
  categories: categoriesSchema,
  publicText: z.string().trim().min(1, 'Write a few words for the next person').max(1000),
  privateNote: z.string().trim().max(1000).optional(),
});
export type SubmitReviewInput = z.infer<typeof submitReviewInputSchema>;

export const listingReviewsQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(6),
});
export type ListingReviewsQuery = z.input<typeof listingReviewsQuerySchema>;

export const hideReviewInputSchema = z.object({ reason: z.string().trim().min(1).max(500) });
export type HideReviewInput = z.infer<typeof hideReviewInputSchema>;

export type ReviewCategories = Partial<Record<ReviewCategory, number>>;

export interface ReviewContentDto {
  rating: number | null;
  categories: ReviewCategories;
  publicText: string;
  privateNote: string;
  submittedAt: string | null;
  publishedAt: string | null;
}

export interface ReviewStateDto {
  bookingId: string;
  role: ReviewRole;
  other: { firstName: string; initials: string; avatarUrl: string | null };
  listing: { id: string; title: string; coverPhotoUrl: string | null };
  checkIn: IsoDate;
  checkOut: IsoDate;
  /** Last day to write or edit, e.g. '2026-12-15'. */
  lastDay: IsoDate;
  /** 'open' while the stay is completed, the window runs and nothing is published yet. */
  status: 'not_open' | 'open' | 'closed';
  mine: ReviewContentDto | null;
  /** The other side submitted (their text stays hidden until both are published). */
  otherSubmitted: boolean;
  /** Their review of the viewer, once published; `privateNote` is the note they left the viewer. */
  theirs: ReviewContentDto | null;
}

export interface PublicReviewDto {
  id: string;
  author: { firstName: string; initials: string; avatarUrl: string | null };
  rating: number;
  text: string;
  /** Month of the stay, 'YYYY-MM'. */
  stayedIn: string;
  nights: number;
  publishedAt: string;
}

export interface ListingReviewsDto {
  summary: { average: number | null; count: number; categories: ReviewCategories };
  items: PublicReviewDto[];
  nextCursor: string | null;
}

/** On BookingDto for completed stays: lets Trips and the reservation offer "Write a review". */
export interface BookingReviewDto {
  lastDay: IsoDate;
  open: boolean;
  mine: 'none' | 'draft' | 'submitted' | 'published';
  otherSubmitted: boolean;
}
