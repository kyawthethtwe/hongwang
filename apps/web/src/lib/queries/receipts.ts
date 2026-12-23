'use client';

import type { ReceiptLinkDto } from '@hongwang/shared';
import { useMutation } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';

/** Downloads a payment's receipt: seq 1 is the checkout payment, later ones a monthly stay's months. */
export function useDownloadReceipt(bookingId: string) {
  return useMutation({
    mutationFn: (seq: number) => apiFetch<ReceiptLinkDto>(`/bookings/${bookingId}/receipts/${seq}`),
    // The file comes as an attachment, so the page stays open.
    onSuccess: ({ url }) => window.location.assign(url),
  });
}
