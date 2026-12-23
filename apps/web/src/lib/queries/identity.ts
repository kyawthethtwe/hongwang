import type { IdentityFileKind, IdentityStatusDto, SubmitIdentityInput, UploadTarget } from '@hongwang/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { uploadFile } from '@/lib/api/upload';
import { hostKeys } from './host';

export const identityKeys = {
  me: () => ['identity', 'me'] as const,
};

export function useIdentityStatus() {
  return useQuery({ queryKey: identityKeys.me(), queryFn: () => apiFetch<IdentityStatusDto>('/identity/me') });
}

/** Uploads one ID photo to private storage and returns its key for the submission. */
export async function uploadIdentityPhoto(kind: IdentityFileKind, file: File, onProgress?: (percent: number) => void): Promise<string> {
  const target = await apiFetch<UploadTarget>('/identity/upload-url', {
    method: 'POST',
    body: { kind, contentType: file.type, size: file.size },
  });
  await uploadFile(target, file, onProgress);
  return target.key;
}

export function useSubmitIdentity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SubmitIdentityInput) => apiFetch<IdentityStatusDto>('/identity', { method: 'POST', body: input }),
    onSuccess: (dto) => {
      qc.setQueryData(identityKeys.me(), dto);
      // The onboarding steps and MeDto.kycStatus change too.
      void qc.invalidateQueries({ queryKey: hostKeys.onboarding() });
      void qc.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
  });
}
