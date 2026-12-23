'use client';

import type {
  DisputeDepositInput,
  GiveNoticeInput,
  MoveOutDto,
  SendDepositItemsInput,
  StayLongerInput,
  UploadTarget,
} from '@hongwang/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { uploadFile } from '@/lib/api/upload';
import { rentKeys } from './rent';

/** Leaving early, staying longer and the deposit (M5 batch 3). Owner: Bookings & Payments module. */
export const moveOutKeys = {
  detail: (bookingId: string) => ['move-out', bookingId] as const,
};

export function useMoveOut(bookingId: string) {
  return useQuery({
    queryKey: moveOutKeys.detail(bookingId),
    queryFn: ({ signal }) => apiFetch<MoveOutDto>(`/bookings/${bookingId}/move-out`, { signal }),
  });
}

/** Every action answers with the new MoveOutDto; the stay's dates, rent and payouts may have changed too. */
function useMoveOutAction<T = void>(bookingId: string, path: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: T) => apiFetch<MoveOutDto>(`/bookings/${bookingId}/${path}`, { method: 'POST', body: body ?? undefined }),
    onSuccess: (dto) => {
      qc.setQueryData(moveOutKeys.detail(bookingId), dto);
      void qc.invalidateQueries({ queryKey: rentKeys.schedule(bookingId) });
      void qc.invalidateQueries({ queryKey: ['bookings'] });
      void qc.invalidateQueries({ queryKey: ['host'] });
      void qc.invalidateQueries({ queryKey: ['listings', 'availability'] });
    },
    // The other side may have acted first: show what's true now.
    onError: () => void qc.invalidateQueries({ queryKey: moveOutKeys.detail(bookingId) }),
  });
}

export const useGiveNotice = (id: string) => useMoveOutAction<GiveNoticeInput>(id, 'move-out/notice');
export const useAskLonger = (id: string) => useMoveOutAction<StayLongerInput>(id, 'move-out/longer');
export const useAcceptLonger = (id: string) => useMoveOutAction(id, 'move-out/longer/accept');
export const useDeclineLonger = (id: string) => useMoveOutAction(id, 'move-out/longer/decline');
export const useSendDepositItems = (id: string) => useMoveOutAction<SendDepositItemsInput>(id, 'deposit/items');
export const useAgreeDeposit = (id: string) => useMoveOutAction(id, 'deposit/agree');
export const useDisputeDeposit = (id: string) => useMoveOutAction<DisputeDepositInput>(id, 'deposit/dispute');

/** Uploads one photo of a damage item to private storage and returns its key. */
export async function uploadDepositPhoto(bookingId: string, file: File, onProgress?: (percent: number) => void): Promise<string> {
  const target = await apiFetch<UploadTarget>(`/bookings/${bookingId}/deposit/upload-url`, {
    method: 'POST',
    body: { contentType: file.type, size: file.size },
  });
  await uploadFile(target, file, onProgress);
  return target.key;
}
