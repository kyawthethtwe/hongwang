'use client';

import type { DataExportDto, DataExportLinkDto } from '@hongwang/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';

/** "Download your data". Owner: Auth & Accounts module. */
const dataExportKey = ['account', 'data-export'] as const;

/** The latest request, or null. Checks again every few seconds while the file is being made. */
export function useDataExport() {
  return useQuery({
    queryKey: dataExportKey,
    queryFn: async ({ signal }) => (await apiFetch<DataExportDto | null>('/users/me/data-export', { signal })) || null,
    refetchInterval: (q) => (q.state.data?.status === 'preparing' ? 4000 : false),
  });
}

export function useRequestDataExport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<DataExportDto>('/users/me/data-export', { method: 'POST' }),
    onSuccess: (dto) => qc.setQueryData(dataExportKey, dto),
    onError: () => qc.invalidateQueries({ queryKey: dataExportKey }),
  });
}

export function useDownloadDataExport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<DataExportLinkDto>('/users/me/data-export/file'),
    // The file comes as an attachment, so the page stays open.
    onSuccess: ({ url }) => window.location.assign(url),
    onError: () => qc.invalidateQueries({ queryKey: dataExportKey }),
  });
}
