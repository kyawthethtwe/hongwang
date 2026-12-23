'use client';

import {
  HOST_RELATION_LABELS,
  HOST_RELATIONS,
  HOST_ROOM_COUNT_LABELS,
  HOST_ROOM_COUNTS,
  type HostOnboardingDto,
  type HostOnboardingInput,
  type PayoutAccountDto,
} from '@hongwang/shared';
import { Check } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { useHostOnboarding, useSaveOnboarding } from '@/lib/queries/host';
import { UserMenu } from '@/components/layout/user-menu';
import { Button } from '@/components/ui/button';
import { Badge, Banner } from '@/components/ui/feedback';
import { Field, Radio, Select } from '@/components/ui/field';
import { PageTitle } from '@/components/ui/surfaces';
import { cn } from '@/lib/utils';
import { CreateListingButton } from './create-listing-button';
import { FocusedHeader } from './focused-header';
import { IdentityStep } from './identity-step';
import { PayoutAccountBadge, PayoutAccountForm } from './payout-account-form';
import { PageSkeleton, QueryError } from './query-state';

type Step = 'about' | 'identity' | 'payouts' | 'review';
const STEPS: { id: Step; label: string; sub: string }[] = [
  { id: 'about', label: 'About you', sub: 'You and the place' },
  { id: 'identity', label: 'Verify your identity', sub: 'ID card or passport and a selfie' },
  { id: 'payouts', label: 'Get paid', sub: 'Your bank account' },
  { id: 'review', label: 'In review', sub: 'Usually within 1 business day' },
];

function firstStep(o: HostOnboardingDto): Step {
  if (!o.steps.about) return 'about';
  if (!o.steps.identity) return 'identity';
  if (!o.steps.payouts) return 'payouts';
  return 'review';
}

function AboutStep({ onboarding, onNext }: { onboarding: HostOnboardingDto; onNext: () => void }) {
  const save = useSaveOnboarding();
  const [relation, setRelation] = useState<HostOnboardingInput['relation'] | null>(onboarding.relation);
  const [roomCount, setRoomCount] = useState<HostOnboardingInput['roomCount']>(onboarding.roomCount ?? '1');
  const [touched, setTouched] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!relation) return;
    try {
      await save.mutateAsync({ relation, roomCount });
      onNext();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <h2 className="m-0 font-display text-[22px] font-medium">About you</h2>
      <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0" aria-describedby={touched && !relation ? 'relation-error' : undefined}>
        <legend className="mb-2 p-0 font-semibold">How are you connected to the place?</legend>
        {HOST_RELATIONS.map((r) => (
          <label key={r} className="flex min-h-11 cursor-pointer items-center gap-2.5">
            <Radio name="relation" value={r} checked={relation === r} onChange={() => setRelation(r)} />
            {HOST_RELATION_LABELS[r]}
          </label>
        ))}
        {touched && !relation && (
          <p id="relation-error" role="alert" className="m-0 text-[13px] font-medium text-danger-ink">
            Choose one
          </p>
        )}
      </fieldset>
      <Field label="How many rooms will you list?" className="max-w-60">
        {(p) => (
          <Select {...p} value={roomCount} onChange={(e) => setRoomCount(e.target.value as HostOnboardingInput['roomCount'])}>
            {HOST_ROOM_COUNTS.map((c) => (
              <option key={c} value={c}>
                {HOST_ROOM_COUNT_LABELS[c]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Button type="submit" size="lg" className="self-start px-[22px]" loading={save.isPending}>
        Continue
      </Button>
    </form>
  );
}

function PayoutsStep({ account, onNext }: { account: PayoutAccountDto | null; onNext: () => void }) {
  const [editing, setEditing] = useState(!account);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="m-0 font-display text-[22px] font-medium">Get paid</h2>
        <p className="m-0 mt-1 text-ink-2">
          Payouts go to your bank account 24 hours after each guest checks in, as a transfer in Thai baht.
        </p>
      </div>
      {account && !editing ? (
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-card border border-line px-4 py-3">
            <span className="font-semibold">
              {account.bankName} <span className="font-tabular">•••• {account.last4}</span>
            </span>
            <PayoutAccountBadge status={account.status} />
            <Button variant="ghost" className="ml-auto" onClick={() => setEditing(true)}>
              Change
            </Button>
          </div>
          {account.status === 'rejected' && (
            <Banner tone="danger" title="Please fix your bank details.">
              {account.rejectReason}
            </Banner>
          )}
          <Button size="lg" className="self-start px-[22px]" onClick={onNext}>
            Continue
          </Button>
        </>
      ) : (
        <>
          <PayoutAccountForm account={account} submitLabel="Save and continue" onSaved={onNext} />
          <p className="m-0 text-sm text-muted">
            Not now?{' '}
            <button type="button" className="min-h-11 cursor-pointer border-0 bg-transparent p-0 font-medium text-brand underline" onClick={onNext}>
              Add it later from Earnings
            </button>
          </p>
        </>
      )}
    </div>
  );
}

function ReviewStep({ kyc, onRetake }: { kyc: HostOnboardingDto['kycStatus']; onRetake: () => void }) {
  const verified = kyc === 'verified';
  if (kyc === 'rejected' || kyc === 'none') {
    return (
      <div className="flex flex-col gap-3.5">
        <Badge tone="warn" className="self-start px-3 text-[13px]">
          {kyc === 'rejected' ? 'Retake needed' : 'ID check not started'}
        </Badge>
        <h2 className="m-0 font-display text-[22px] font-medium">{kyc === 'rejected' ? 'We need new photos of your ID' : 'Verify your identity to publish'}</h2>
        <p className="m-0 text-ink-2">You can keep drafting listings. They can go live once your ID is verified.</p>
        <Button size="lg" className="self-start px-5" onClick={onRetake}>
          {kyc === 'rejected' ? 'Retake the photos' : 'Verify your identity'}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3.5">
      <Badge tone={verified ? 'brand' : 'warn'} className="self-start px-3 text-[13px]">
        {verified ? 'Verified' : 'In review'}
      </Badge>
      <h2 className="m-0 font-display text-[22px] font-medium">{verified ? 'Your ID is verified' : 'We’re checking your ID'}</h2>
      <p className="m-0 text-ink-2">
        {verified
          ? 'You can publish listings as soon as they pass our listing review.'
          : 'Most checks finish within 1 business day. We’ll email you when it’s done. If a photo isn’t clear, you’ll be asked to retake just that one.'}
      </p>
      <div className="flex flex-wrap gap-2.5">
        <CreateListingButton icon={false} className="px-5">
          Draft your first listing
        </CreateListingButton>
        <Button asChild variant="outline-dark" size="lg" className="px-5">
          <Link href="/host">Go to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}

/** Become a host: about you, ID check, payouts, in review (design C1). */
export function OnboardingView() {
  const { user } = useSession();
  const { data, error, isLoading, refetch } = useHostOnboarding();
  const [step, setStep] = useState<Step | null>(null);

  useEffect(() => {
    if (data && step === null) setStep(firstStep(data));
  }, [data, step]);

  const current = step ?? 'about';
  const reached = (s: Step) => {
    if (!data) return s === 'about';
    const order = STEPS.findIndex((x) => x.id === s);
    const furthest = STEPS.findIndex((x) => x.id === firstStep(data));
    return order <= Math.max(furthest, STEPS.findIndex((x) => x.id === current));
  };
  const done = (s: Step) =>
    !!data && (s === 'about' ? data.steps.about : s === 'identity' ? data.steps.identity : s === 'payouts' ? data.steps.payouts : false);
  const name = user ? `${user.firstName} ${user.lastName ? `${user.lastName[0]}.` : ''}`.trim() : 'your name';

  return (
    <>
      <FocusedHeader
        hosting
        actions={
          <>
            <Button asChild variant="ghost" shape="pill">
              <Link href="/host">Save and exit</Link>
            </Button>
            <UserMenu mode="host" />
          </>
        }
      />
      <main className="mx-auto box-border w-full max-w-[1120px] px-4 pt-8 pb-14 sm:px-10">
        <PageTitle>Set up hosting{user ? `, ${user.firstName}` : ''}</PageTitle>
        <p className="m-0 mt-1 mb-7 text-ink-2">
          You can draft listings right away. Publishing unlocks once we’ve checked your ID.
        </p>
        {isLoading ? (
          <PageSkeleton rows={2} />
        ) : error || !data ? (
          <QueryError error={error} retry={() => void refetch()} what="hosting setup" />
        ) : (
          <div className="flex flex-wrap items-start gap-8">
            <nav aria-label="Setup steps" className="max-w-[280px] flex-[1_1_240px]">
              <ol className="m-0 flex list-none flex-col gap-1 p-0">
                {STEPS.map((s, i) => {
                  const isCurrent = s.id === current;
                  const isDone = done(s.id) && !isCurrent;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        aria-current={isCurrent ? 'step' : undefined}
                        disabled={!reached(s.id)}
                        onClick={() => setStep(s.id)}
                        className={cn(
                          'flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-button border-0 px-3 py-2 text-left text-ink disabled:cursor-not-allowed disabled:opacity-60',
                          isCurrent ? 'bg-surface' : 'bg-transparent hover:bg-subtle',
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            'box-border flex size-7 flex-none items-center justify-center rounded-full border-2 text-[13px] font-bold',
                            isDone
                              ? 'border-brand bg-brand text-white'
                              : isCurrent
                                ? 'border-brand bg-surface text-brand'
                                : 'border-line-strong bg-surface text-muted',
                          )}
                        >
                          {isDone ? <Check className="size-4" /> : i + 1}
                        </span>
                        <span className="flex flex-col">
                          <span className="font-semibold">
                            {s.label}
                            {isDone && <span className="sr-only"> (done)</span>}
                          </span>
                          <span className="text-[13px] text-muted">{s.sub}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </nav>
            <section
              aria-label={STEPS.find((s) => s.id === current)!.label}
              className="box-border flex min-w-0 flex-[999_1_520px] flex-col gap-5 rounded-sheet border border-line bg-surface p-5 sm:p-7"
            >
              {current === 'about' && <AboutStep onboarding={data} onNext={() => setStep('identity')} />}
              {current === 'identity' && <IdentityStep name={name} onNext={() => setStep('payouts')} />}
              {current === 'payouts' && <PayoutsStep account={data.payoutAccount} onNext={() => setStep('review')} />}
              {current === 'review' && <ReviewStep kyc={data.kycStatus} onRetake={() => setStep('identity')} />}
            </section>
          </div>
        )}
      </main>
    </>
  );
}
