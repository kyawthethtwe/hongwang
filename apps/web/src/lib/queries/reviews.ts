'use client';

import type { ListingReviewsDto, ReviewStateDto, SaveReviewInput, SubmitReviewInput } from '@hongwang/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';

/** Review queries. Owner: Reviews module. */
export const reviewKeys = {
  state: (bookingId: string) => ['reviews', 'booking', bookingId] as const,
  listing: (listingId: string) => ['reviews', 'listing', listingId] as const,
};

export function useReviewState(bookingId: string) {
  return useQuery({
    queryKey: reviewKeys.state(bookingId),
    queryFn: ({ signal }) => apiFetch<ReviewStateDto>(`/bookings/${bookingId}/review`, { signal }),
  });
}

function useReviewMutation<T>(bookingId: string, send: (input: T) => Promise<ReviewStateDto>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: (state) => {
      qc.setQueryData(reviewKeys.state(bookingId), state);
      // Trips, the trip page and the reservation show the review status.
      void qc.invalidateQueries({ queryKey: ['bookings'] });
      void qc.invalidateQueries({ queryKey: ['host'] });
    },
  });
}

export const useSaveReview = (bookingId: string) =>
  useReviewMutation(bookingId, (input: SaveReviewInput) => apiFetch<ReviewStateDto>(`/bookings/${bookingId}/review`, { method: 'PUT', body: input }));

export const useSubmitReview = (bookingId: string) =>
  useReviewMutation(bookingId, (input: SubmitReviewInput) =>
    apiFetch<ReviewStateDto>(`/bookings/${bookingId}/review/submit`, { method: 'POST', body: input }),
  );

export function useListingReviews(listingId: string, pageSize = 6) {
  return useInfiniteQuery({
    queryKey: reviewKeys.listing(listingId),
    queryFn: ({ signal, pageParam }) =>
      apiFetch<ListingReviewsDto>(`/listings/${listingId}/reviews`, { query: { cursor: pageParam, limit: pageSize }, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}
