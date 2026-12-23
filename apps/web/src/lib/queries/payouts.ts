'use client';

import type { EarningsDto, PayoutAccountDto, PayoutAccountInput } from '@hongwang/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api/client';
import { hostKeys } from './host';

/** Owner: Payouts module. The host's Earnings page and bank account. */
export const payoutKeys = {
  earnings: ['payouts', 'earnings'] as const,
};

export const useEarnings = () =>
  useQuery({ queryKey: payoutKeys.earnings, queryFn: ({ signal }) => apiFetch<EarningsDto>('/host/earnings', { signal }) });

/** Saving sends the account back for an admin check; onboarding and Earnings both show it. */
export function useSavePayoutAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PayoutAccountInput) => apiFetch<PayoutAccountDto>('/host/payout-account', { method: 'PUT', body: input }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: payoutKeys.earnings }), qc.invalidateQueries({ queryKey: hostKeys.onboarding() })]);
    },
  });
}
