'use client';

import type { CheckoutPaymentMethod, RentIntentDto, RentScheduleDto } from '@hongwang/shared';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';

/** Monthly rent (M5 batch 2). Owner: Bookings & Payments module. */
export const rentKeys = {
  all: ['rent'] as const,
  schedule: (bookingId: string) => ['rent', bookingId] as const,
  intent: (bookingId: string, seq: number, method: CheckoutPaymentMethod) => ['rent', bookingId, 'intent', seq, method] as const,
};

function afterRentChange(qc: QueryClient, dto: RentScheduleDto) {
  qc.setQueryData(rentKeys.schedule(dto.bookingId), dto);
  // An ended stay changes the booking's dates and the host's payouts.
  void qc.invalidateQueries({ queryKey: ['bookings', 'detail', dto.bookingId] });
  void qc.invalidateQueries({ queryKey: ['host'] });
}

export function useRentSchedule(bookingId: string, opts: { enabled?: boolean; pollMs?: number | false } = {}) {
  return useQuery({
    queryKey: rentKeys.schedule(bookingId),
    queryFn: ({ signal }) => apiFetch<RentScheduleDto>(`/bookings/${bookingId}/rent`, { signal }),
    enabled: opts.enabled ?? true,
    refetchInterval: opts.pollMs ?? false,
  });
}

export function useRentAutopay(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (autopay: boolean) => apiFetch<RentScheduleDto>(`/bookings/${bookingId}/rent/autopay`, { method: 'PATCH', body: { autopay } }),
    onSuccess: (dto) => afterRentChange(qc, dto),
  });
}

/** Creates (or reuses) the PaymentIntent for one rent month. One per method choice, as at checkout. */
export function useRentIntent(bookingId: string, seq: number, method: CheckoutPaymentMethod, enabled: boolean) {
  return useQuery({
    queryKey: rentKeys.intent(bookingId, seq, method),
    queryFn: () => apiFetch<RentIntentDto>(`/bookings/${bookingId}/rent/${seq}/intent`, { method: 'POST', body: { method } }),
    enabled,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

/** Dev-only simulated payment (no Stripe keys). */
export function useSimulateRent(bookingId: string, seq: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<RentScheduleDto>(`/bookings/${bookingId}/rent/${seq}/simulate`, { method: 'POST' }),
    onSuccess: (dto) => afterRentChange(qc, dto),
  });
}
