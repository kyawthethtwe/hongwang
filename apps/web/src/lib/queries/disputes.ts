'use client';

import type { BookingDto, OpenDisputeInput, UploadTarget } from '@hongwang/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { uploadFile } from '@/lib/api/upload';
import { bookingKeys } from './bookings';

/** Guest side of disputes ("Report a problem", design B2). Admin queries are in admin.ts. */

/** Uploads one evidence photo to private storage and returns its key. */
export async function uploadDisputePhoto(bookingId: string, file: File, onProgress?: (percent: number) => void): Promise<string> {
  const target = await apiFetch<UploadTarget>(`/bookings/${bookingId}/dispute/upload-url`, {
    method: 'POST',
    body: { contentType: file.type, size: file.size },
  });
  await uploadFile(target, file, onProgress);
  return target.key;
}

export function useOpenDispute(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OpenDisputeInput) => apiFetch<BookingDto>(`/bookings/${bookingId}/dispute`, { method: 'POST', body: input }),
    onSuccess: (dto) => {
      qc.setQueryData(bookingKeys.detail(dto.id), dto);
      void qc.invalidateQueries({ queryKey: ['bookings', 'mine'] });
    },
  });
}
