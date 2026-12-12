'use client';

import type {
  AdminDisputeDetailDto,
  AdminDisputeDto,
  AdminIdentityDetailDto,
  AdminIdentityQueueItemDto,
  AdminListingDetailDto,
  AdminListingQueueItemDto,
  AdminPayoutAccountDto,
  AdminPayoutDto,
  AdminReportDetailDto,
  AdminReportDto,
  AdminSummaryDto,
  AdminUserDetailDto,
  AdminUserDto,
  AuditEntryDto,
  DisputeStatus,
  Page,
  PayoutStatus,
} from '@hongwang/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';

/** Admin console queries. Owner: Admin module. */
export const adminKeys = {
  all: ['admin'] as const,
  summary: ['admin', 'summary'] as const,
  identity: ['admin', 'identity'] as const,
  identityCheck: (id: string) => ['admin', 'identity', id] as const,
  listings: ['admin', 'listings'] as const,
  listing: (id: string) => ['admin', 'listings', id] as const,
  users: (q: string) => ['admin', 'users', q] as const,
  user: (id: string) => ['admin', 'user', id] as const,
  reports: ['admin', 'reports'] as const,
  report: (id: string) => ['admin', 'reports', id] as const,
  audit: ['admin', 'audit'] as const,
  payouts: (status: PayoutStatus) => ['admin', 'payouts', status] as const,
  payoutAccounts: ['admin', 'payout-accounts'] as const,
  disputes: (status: DisputeStatus) => ['admin', 'disputes', status] as const,
  dispute: (id: string) => ['admin', 'dispute', id] as const,
};

export const useAdminSummary = (enabled: boolean) =>
  useQuery({ queryKey: adminKeys.summary, queryFn: ({ signal }) => apiFetch<AdminSummaryDto>('/admin/summary', { signal }), enabled });

export const useIdentityQueue = () =>
  useQuery({ queryKey: adminKeys.identity, queryFn: ({ signal }) => apiFetch<AdminIdentityQueueItemDto[]>('/admin/identity', { signal }) });

/** Photo links last 5 minutes, so the detail refreshes every 4. */
export const useIdentityCheck = (id: string | null) =>
  useQuery({
    queryKey: adminKeys.identityCheck(id ?? ''),
    queryFn: ({ signal }) => apiFetch<AdminIdentityDetailDto>(`/admin/identity/${id}`, { signal }),
    enabled: !!id,
    staleTime: 0,
    refetchInterval: 4 * 60_000,
  });

export const useListingQueue = () =>
  useQuery({ queryKey: adminKeys.listings, queryFn: ({ signal }) => apiFetch<AdminListingQueueItemDto[]>('/admin/listings', { signal }) });

export const useListingReview = (id: string | null) =>
  useQuery({
    queryKey: adminKeys.listing(id ?? ''),
    queryFn: ({ signal }) => apiFetch<AdminListingDetailDto>(`/admin/listings/${id}`, { signal }),
    enabled: !!id,
  });

export const useAdminUsers = (q: string) =>
  useQuery({ queryKey: adminKeys.users(q), queryFn: ({ signal }) => apiFetch<AdminUserDto[]>('/admin/users', { query: { q }, signal }) });

export const useAdminUser = (id: string | null) =>
  useQuery({
    queryKey: adminKeys.user(id ?? ''),
    queryFn: ({ signal }) => apiFetch<AdminUserDetailDto>(`/admin/users/${id}`, { signal }),
    enabled: !!id,
  });

export const useReports = () =>
  useQuery({ queryKey: adminKeys.reports, queryFn: ({ signal }) => apiFetch<AdminReportDto[]>('/admin/reports', { signal }) });

export const useReport = (id: string | null) =>
  useQuery({
    queryKey: adminKeys.report(id ?? ''),
    queryFn: ({ signal }) => apiFetch<AdminReportDetailDto>(`/admin/reports/${id}`, { signal }),
    enabled: !!id,
  });

export const useAuditLog = () =>
  useInfiniteQuery({
    queryKey: adminKeys.audit,
    queryFn: ({ signal, pageParam }) => apiFetch<Page<AuditEntryDto>>('/admin/audit', { query: { cursor: pageParam, limit: 50 }, signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const useAdminPayouts = (status: PayoutStatus) =>
  useQuery({
    queryKey: adminKeys.payouts(status),
    queryFn: ({ signal }) => apiFetch<AdminPayoutDto[]>('/admin/payouts', { query: { status }, signal }),
  });

export const useAdminPayoutAccounts = () =>
  useQuery({ queryKey: adminKeys.payoutAccounts, queryFn: ({ signal }) => apiFetch<AdminPayoutAccountDto[]>('/admin/payout-accounts', { signal }) });

export const useAdminDisputes = (status: DisputeStatus) =>
  useQuery({
    queryKey: adminKeys.disputes(status),
    queryFn: ({ signal }) => apiFetch<AdminDisputeDto[]>('/admin/disputes', { query: { status }, signal }),
  });

export const useAdminDispute = (id: string | null) =>
  useQuery({
    queryKey: adminKeys.dispute(id ?? ''),
    queryFn: ({ signal }) => apiFetch<AdminDisputeDetailDto>(`/admin/disputes/${id}`, { signal }),
    enabled: !!id,
  });

/** Any admin action: refresh the console (queues, counts, audit log). */
export function useAdminAction<T, R>(send: (input: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: send, onSuccess: () => void qc.invalidateQueries({ queryKey: adminKeys.all }) });
}
