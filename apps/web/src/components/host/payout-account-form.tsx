'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { DEMO_BANK_ACCOUNT, payoutAccountInputSchema, THAI_BANKS, type PayoutAccountDto, type PayoutAccountInput } from '@hongwang/shared';
import { FlaskConical } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { Field, Input, Select } from '@/components/ui/field';
import { errorMessage } from '@/lib/api/client';
import { applyFieldErrors, formErrorMap } from '@/lib/auth/form';
import { useSession } from '@/lib/auth/session';
import { useSavePayoutAccount } from '@/lib/queries/payouts';

const FIELDS = ['bank', 'accountName', 'accountNumber'] as const;

const STATUS: Record<PayoutAccountDto['status'], { label: string; tone: React.ComponentProps<typeof Badge>['tone'] }> = {
  pending: { label: 'Being checked', tone: 'warn' },
  verified: { label: 'Verified', tone: 'brand' },
  rejected: { label: 'Needs a fix', tone: 'danger' },
};

export function PayoutAccountBadge({ status, className }: { status: PayoutAccountDto['status']; className?: string }) {
  return (
    <Badge tone={STATUS[status].tone} className={className}>
      {STATUS[status].label}
    </Badge>
  );
}

/** Portfolio demo: no real bank account is needed. */
function DemoBankInfo({ onUse }: { onUse: () => void }) {
  return (
    <section aria-labelledby="demo-bank-title" className="flex flex-col gap-2 rounded-card border border-info-line bg-info-bg px-5 py-4 text-info-ink">
      <h3 id="demo-bank-title" className="m-0 flex items-center gap-2 text-[15px] font-semibold">
        <FlaskConical aria-hidden className="size-5 shrink-0" />
        Demo bank details: no real money moves
      </h3>
      <p className="m-0 text-sm">
        Use any 10-digit number, like <span className="font-tabular font-semibold whitespace-nowrap">{DEMO_BANK_ACCOUNT.accountNumber}</span>. Payouts
        are recorded here, never sent.
      </p>
      <Button type="button" variant="outline-dark" className="self-start" onClick={onUse}>
        Fill in demo details
      </Button>
    </section>
  );
}

/**
 * Bank account for payouts (onboarding step 3 and Earnings). The number is never sent back, so a
 * change asks for it again.
 */
export function PayoutAccountForm({
  account,
  submitLabel,
  onSaved,
}: {
  account: PayoutAccountDto | null;
  submitLabel: string;
  onSaved: (a: PayoutAccountDto) => void;
}) {
  const { user } = useSession();
  const save = useSavePayoutAccount();
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<PayoutAccountInput>({
    resolver: zodResolver(payoutAccountInputSchema, formErrorMap),
    defaultValues: { bank: account?.bank ?? ('' as PayoutAccountInput['bank']), accountName: account?.accountName ?? '', accountNumber: '' },
  });

  function fillDemo() {
    const name = user ? `${user.firstName} ${user.lastName}`.trim() : '';
    setValue('bank', DEMO_BANK_ACCOUNT.bank, { shouldValidate: true });
    if (!getValues('accountName')) setValue('accountName', name, { shouldValidate: true });
    setValue('accountNumber', DEMO_BANK_ACCOUNT.accountNumber, { shouldValidate: true });
  }

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await save.mutateAsync(values);
      onSaved(saved);
    } catch (err) {
      if (!applyFieldErrors(err, setError, FIELDS)) toast.error(errorMessage(err));
    }
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4" noValidate>
      <DemoBankInfo onUse={fillDemo} />
      <Field label="Bank" error={errors.bank?.message} className="max-w-[360px]">
        {(p) => (
          <Select {...p} {...register('bank')}>
            <option value="" disabled>
              Choose your bank
            </option>
            {THAI_BANKS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Name on the account" hint="As it appears on your ID" error={errors.accountName?.message} className="max-w-[360px]">
        {(p) => <Input autoComplete="name" {...p} {...register('accountName')} />}
      </Field>
      <Field
        label="Account number"
        hint={account ? `Enter the full number again. Saved: •••• ${account.last4}` : '10 to 12 digits; dashes are fine'}
        error={errors.accountNumber?.message}
        className="max-w-[360px]"
      >
        {(p) => <Input inputMode="numeric" autoComplete="off" spellCheck={false} className="font-tabular" {...p} {...register('accountNumber')} />}
      </Field>
      <p className="m-0 text-sm text-muted">We check the name against your ID before the first payout. Only Hongwang staff see the full number.</p>
      <Button type="submit" size="lg" className="self-start px-[22px]" loading={save.isPending}>
        {submitLabel}
      </Button>
    </form>
  );
}
