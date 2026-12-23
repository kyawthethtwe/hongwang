'use client';

import {
  DISPUTE_REASON_LABELS,
  disputeRefund,
  toBaht,
  toSatang,
  hostPayoutAfterRefund,
  type AdminDisputeDetailDto,
  type AdminDisputeDto,
  type DecideDepositInput,
  type DecideDisputeInput,
  type DisputeOutcome,
  type DisputeStatus,
} from '@hongwang/shared';
import { format, parseISO } from 'date-fns';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { toast } from 'sonner';
import { DepositItems } from '@/components/booking/deposit-lines';
import { Button } from '@/components/ui/button';
import { Badge, Banner, EmptyState, Skeleton } from '@/components/ui/feedback';
import { Checkbox, Field, Input, RadioCard, Select, Textarea } from '@/components/ui/field';
import { Tabs } from '@/components/ui/overlays';
import { apiFetch, errorMessage } from '@/lib/api/client';
import { formatStay, formatTHB, pluralize } from '@/lib/format';
import { useAdminAction, useAdminDispute, useAdminDisputes } from '@/lib/queries/admin';
import { cn } from '@/lib/utils';

const when = (iso: string) => format(parseISO(iso), 'EEE, MMM d, HH:mm');

const TABS: { value: DisputeStatus; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'decided', label: 'Decided' },
];

const SOURCE_TITLES = { chargeback: 'Card chargeback', deposit: 'Deposit', guest: 'Problem' } as const;
const title = (d: AdminDisputeDto) => `${d.ref} · ${d.reason ? DISPUTE_REASON_LABELS[d.reason] : SOURCE_TITLES[d.source]}`;

/** "6 h after check-in" */
function reportedAfter(d: AdminDisputeDto): string {
  const hours = Math.round((Date.parse(d.openedAt) - Date.parse(d.checkInAt)) / 3_600_000);
  if (hours < 0) return `${pluralize(-hours, 'h', 'h')} before check-in`;
  return hours === 0 ? 'At check-in' : `${pluralize(hours, 'h', 'h')} after check-in`;
}

/** Owner: Admin module. Disputes (design D1): read the evidence and the conversation, then decide. */
export function DisputesView() {
  const [tab, setTab] = useQueryState('status', { defaultValue: 'open' });
  const status = (TABS.some((t) => t.value === tab) ? tab : 'open') as DisputeStatus;
  const [selected, setSelected] = useQueryState('id');
  const list = useAdminDisputes(status);
  const items = list.data ?? [];
  const id = items.some((d) => d.id === selected) ? selected : (items[0]?.id ?? null);

  return (
    <>
      <h1 className="m-0 font-display text-[30px] font-medium tracking-[-0.01em]">Disputes</h1>
      <p className="-mt-2.5 mb-0 text-muted">
        Problems guests reported within 24 hours of check-in, deposits they don’t agree on, and card chargebacks. The money waits until it’s
        decided.
      </p>
      <Tabs
        value={status}
        onValueChange={(v) => {
          void setSelected(null);
          void setTab(v);
        }}
        items={TABS}
      />
      {list.isLoading ? (
        <Skeleton className="h-40" />
      ) : list.isError ? (
        <Banner tone="danger">{errorMessage(list.error)}</Banner>
      ) : items.length === 0 ? (
        <EmptyState title={status === 'open' ? 'No open disputes' : 'Nothing decided yet'}>
          {status === 'open' ? 'When a guest reports a problem, it shows up here.' : 'Decided disputes show up here.'}
        </EmptyState>
      ) : (
        <div className="flex flex-wrap items-start gap-5">
          <ul aria-label="Disputes" className="m-0 flex w-full list-none flex-col gap-2 p-0 lg:w-[300px] lg:flex-none">
            {items.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  aria-current={d.id === id ? 'true' : undefined}
                  onClick={() => void setSelected(d.id)}
                  className={cn(
                    'flex w-full flex-col gap-1 rounded-card border-2 bg-surface p-3.5 text-left',
                    d.id === id ? 'border-ink' : 'border-line hover:border-line-strong',
                  )}
                >
                  <span className="font-semibold">{title(d)}</span>
                  <span className="text-sm text-ink-2">
                    {d.guest.name} vs {d.host.name} · {when(d.openedAt)}
                  </span>
                  {d.source === 'chargeback' && <Badge tone="info" className="self-start">Decided by the bank</Badge>}
                </button>
              </li>
            ))}
          </ul>
          {id && <DisputeDetail key={id} id={id} />}
        </div>
      )}
    </>
  );
}

function DisputeDetail({ id }: { id: string }) {
  const q = useAdminDispute(id);
  const d = q.data;
  if (q.isLoading) return <Skeleton className="h-96 min-w-0 flex-[999_1_420px]" />;
  if (!d) return <Banner tone="danger">{errorMessage(q.error)}</Banner>;
  const open = d.status === 'open';
  const guest = d.guest.name;
  const host = d.host.name;
  const tile = 'rounded-button bg-canvas p-3.5';

  return (
    <section aria-label={`Dispute ${d.ref}`} className="flex min-w-0 flex-[999_1_420px] flex-col gap-4 rounded-sheet border border-line bg-surface p-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h2 className="m-0 font-display text-xl font-medium">{title(d)}</h2>
          <p className="m-0 mt-0.5 text-ink-2">
            {guest} (guest) vs {host} (host) · {d.booking.listingTitle} · {formatStay(d.booking.checkIn, d.booking.checkOut)} · {d.booking.ref}
          </p>
        </div>
        <Badge tone={open ? 'warn' : 'brand'} className="px-3 text-[13px]">
          {open ? (d.deposit ? 'Open · deposit held' : 'Open · payout on hold') : 'Decided'}
        </Badge>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        <div className={tile}>
          <p className="m-0 text-[13px] text-ink-2">Guest paid</p>
          <p className="m-0 mt-0.5 text-xl font-bold font-tabular">{formatTHB(d.guestPaid)}</p>
        </div>
        {d.deposit ? (
          <DepositTiles d={d} deposit={d.deposit} tile={tile} />
        ) : (
          <>
            <div className={cn(tile, open && 'bg-warn-bg')}>
              <p className={cn('m-0 text-[13px]', open ? 'text-warn-ink' : 'text-ink-2')}>{open ? 'Host payout on hold' : 'Host payout'}</p>
              <p className="m-0 mt-0.5 text-xl font-bold font-tabular">{d.payout ? formatTHB(open ? d.payout.amount : (d.hostAmount ?? 0)) : '—'}</p>
            </div>
            <div className={tile}>
              <p className="m-0 text-[13px] text-ink-2">{d.source === 'chargeback' ? 'Disputed by the bank' : 'Reported'}</p>
              <p className="m-0 mt-0.5 text-xl font-bold">{d.source === 'chargeback' ? formatTHB(d.disputedAmount ?? d.guestPaid) : reportedAfter(d)}</p>
            </div>
          </>
        )}
      </div>

      {d.source === 'chargeback' ? (
        <Banner tone="info" title="The guest’s bank decides chargebacks.">
          Answer it in the Stripe Dashboard ({d.stripeDisputeId}). The payout is settled automatically when Stripe closes the dispute.
        </Banner>
      ) : (
        <>
          {d.description && (
            <p className="m-0 whitespace-pre-line">
              {d.deposit && <span className="font-semibold">{guest}: </span>}“{d.description}”
            </p>
          )}
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-[1_1_260px] flex-col gap-2">
              <h3 className="m-0 text-base font-semibold">{d.deposit ? `What ${host} sent` : 'Evidence from the guest'}</h3>
              {d.deposit ? (
                <DepositItems items={d.deposit.items} />
              ) : d.photos.length ? (
                <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0">
                  {d.photos.map((p, i) => (
                    <li key={p.url}>
                      <a href={p.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-field border border-line">
                        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private link */}
                        <img src={p.url} alt={`Guest photo ${i + 1}`} className="block h-[100px] w-full object-cover" />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-muted">No photos.</p>
              )}
            </div>
            <div className="flex flex-[1_1_300px] flex-col gap-2">
              <h3 className="m-0 text-base font-semibold">Messages between guest and host</h3>
              {d.messages.length ? (
                <ol aria-label="Messages between guest and host" className="m-0 flex max-h-[320px] list-none flex-col gap-2 overflow-y-auto p-0">
                  {d.messages.map((m) => (
                    <li key={m.id} className="rounded-button bg-canvas px-3 py-2.5">
                      <span className="block text-[13px] text-muted">
                        {m.sender === 'guest' ? guest : host} · {when(m.createdAt)}
                      </span>
                      {m.body}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="m-0 text-muted">They haven’t messaged each other.</p>
              )}
            </div>
          </div>
        </>
      )}

      {!open ? <Outcome d={d} /> : d.deposit ? <DepositDecision d={d} deposit={d.deposit} /> : d.source === 'guest' && <Decision d={d} />}
    </section>
  );
}

function Outcome({ d }: { d: AdminDisputeDetailDto }) {
  const guest = d.guest.name;
  const host = d.host.name;
  const text =
    d.source === 'chargeback'
      ? d.decision === 'full'
        ? `Chargeback lost: ${guest}’s bank returned ${formatTHB(d.refundAmount ?? 0)}. ${host} gets no payout for this stay.`
        : `Chargeback won: ${host}’s payout of ${formatTHB(d.hostAmount ?? 0)} goes ahead.`
      : d.source === 'deposit'
        ? `Decided: ${host} keeps ${formatTHB(d.hostAmount ?? 0)} of the deposit; ${guest} gets ${formatTHB(d.refundAmount ?? 0)} back.`
        : d.decision === 'full'
          ? `Decided: full refund of ${formatTHB(d.refundAmount ?? 0)} to ${guest}. ${host}’s payout is cancelled.`
          : d.decision === 'partial'
            ? `Decided: ${formatTHB(d.refundAmount ?? 0)} refunded to ${guest}; ${host} keeps ${formatTHB(d.hostAmount ?? 0)}.`
            : `Decided: no refund; ${host} keeps the full ${formatTHB(d.hostAmount ?? 0)}.`;
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3.5">
      <p role="status" className="m-0 rounded-field bg-brand-soft px-3.5 py-3 font-medium text-brand-ink">
        {text}
      </p>
      {d.note && <p className="m-0 text-ink-2">Note to both: “{d.note}”</p>}
      {d.decidedAt && (
        <p className="m-0 text-sm text-muted">
          {d.decidedBy ? `${d.decidedBy.name} · ` : 'Stripe · '}
          {when(d.decidedAt)}
        </p>
      )}
    </div>
  );
}

function Decision({ d }: { d: AdminDisputeDetailDto }) {
  const nights = d.paid.nights;
  const [choice, setChoice] = useState<DecideDisputeInput['decision']>(nights > 1 ? 'partial' : 'full');
  const [refundNights, setRefundNights] = useState(Math.max(1, nights - 1));
  const [cleaning, setCleaning] = useState(true);
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const decide = useAdminAction((input: DecideDisputeInput) =>
    apiFetch<AdminDisputeDetailDto>(`/admin/disputes/${d.id}/decide`, { method: 'POST', body: input }),
  );
  const guest = d.guest.name.split(' ')[0];
  const host = d.host.name.split(' ')[0];

  const price = (o: DisputeOutcome) => {
    const r = disputeRefund(d.paid, o);
    return { refund: r.refundTotal, keep: hostPayoutAfterRefund(d.paid, r) };
  };
  const full = price({ decision: 'full' });
  const partial = price({ decision: 'partial', nights: refundNights, cleaning });
  const none = price({ decision: 'none' });
  const noteError = touched && note.trim().length < 10 ? 'Explain the decision to both sides (at least 10 characters)' : undefined;

  function submit() {
    setTouched(true);
    if (note.trim().length < 10) return;
    const input: DecideDisputeInput =
      choice === 'partial' ? { decision: 'partial', nights: refundNights, cleaning, note } : { decision: choice, note };
    decide.mutate(input, {
      onSuccess: () => toast.success('Decision sent to both sides.'),
      onError: (err) => toast.error(errorMessage(err)),
    });
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3.5">
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 p-0 font-semibold">Decision</legend>
        <RadioCard
          name="decision"
          checked={choice === 'full'}
          onChange={() => setChoice('full')}
          title="Full refund to guest"
          sub={`${guest} gets ${formatTHB(full.refund)} back. ${host} gets no payout for this stay.`}
        />
        <RadioCard
          name="decision"
          checked={choice === 'partial'}
          onChange={() => setChoice('partial')}
          title={`Refund ${pluralize(refundNights, 'night')}`}
          sub={`${guest} gets ${formatTHB(partial.refund)} back (${pluralize(refundNights, 'night')}${cleaning ? ' and the cleaning fee' : ''}). ${host} gets ${formatTHB(partial.keep)}.`}
        />
        {choice === 'partial' && (
          <div className="ml-4 flex flex-wrap items-end gap-4">
            <Field label="Nights to refund" className="w-40">
              {(p) => (
                <Select {...p} value={refundNights} onChange={(e) => setRefundNights(Number(e.target.value))}>
                  {Array.from({ length: nights }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {pluralize(n, 'night')}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <label className="flex min-h-11 items-center gap-2">
              <Checkbox checked={cleaning} onChange={(e) => setCleaning(e.target.checked)} />
              Refund the cleaning fee ({formatTHB(d.paid.cleaningFee)})
            </label>
          </div>
        )}
        <RadioCard
          name="decision"
          checked={choice === 'none'}
          onChange={() => setChoice('none')}
          title="Release payout to host"
          sub={`${guest} gets nothing back. ${host} gets the full ${formatTHB(none.keep)}.`}
        />
      </fieldset>
      <Field label="Note sent to both guest and host" error={noteError}>
        {(p) => <Textarea rows={2} {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <Button className="self-start px-6" size="lg" loading={decide.isPending} onClick={submit}>
        Confirm decision
      </Button>
    </div>
  );
}

type Deposit = NonNullable<AdminDisputeDetailDto['deposit']>;

function DepositTiles({ d, deposit, tile }: { d: AdminDisputeDetailDto; deposit: Deposit; tile: string }) {
  const open = d.status === 'open';
  return (
    <>
      <div className={cn(tile, open && 'bg-warn-bg')}>
        <p className={cn('m-0 text-[13px]', open ? 'text-warn-ink' : 'text-ink-2')}>{open ? 'Deposit held' : 'Host keeps'}</p>
        <p className="m-0 mt-0.5 text-xl font-bold font-tabular">{formatTHB(open ? deposit.left : (d.hostAmount ?? 0))}</p>
      </div>
      <div className={tile}>
        <p className="m-0 text-[13px] text-ink-2">Host asked to keep</p>
        <p className="m-0 mt-0.5 text-xl font-bold font-tabular">{formatTHB(deposit.itemsTotal)}</p>
      </div>
    </>
  );
}

/** How much of the deposit the host keeps, from nothing up to what they asked for. */
function DepositDecision({ d, deposit }: { d: AdminDisputeDetailDto; deposit: Deposit }) {
  const asked = deposit.itemsTotal;
  const [choice, setChoice] = useState<'all' | 'part' | 'none'>('all');
  const [baht, setBaht] = useState(String(Math.floor(toBaht(asked) / 2)));
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const decide = useAdminAction((input: DecideDepositInput) =>
    apiFetch<AdminDisputeDetailDto>(`/admin/disputes/${d.id}/decide-deposit`, { method: 'POST', body: input }),
  );
  const guest = d.guest.name.split(' ')[0];
  const host = d.host.name.split(' ')[0];
  const part = toSatang(Math.round(Number(baht) || 0));
  const keep = choice === 'all' ? asked : choice === 'none' ? 0 : part;
  const partError = choice === 'part' && (part <= 0 || part >= asked) ? `Between ฿1 and ${formatTHB(asked - 100)}` : undefined;
  const noteError = touched && note.trim().length < 10 ? 'Explain the decision to both sides (at least 10 characters)' : undefined;
  const result = (k: number) => `${host} gets ${formatTHB(k)}. ${formatTHB(deposit.left - k)} goes back to ${guest}.`;

  function submit() {
    setTouched(true);
    if (partError || note.trim().length < 10) return;
    decide.mutate(
      { keep, note },
      { onSuccess: () => toast.success('Decision sent to both sides.'), onError: (err) => toast.error(errorMessage(err)) },
    );
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3.5">
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 p-0 font-semibold">Decision</legend>
        <RadioCard name="deposit-decision" checked={choice === 'all'} onChange={() => setChoice('all')} title={`Host keeps all ${formatTHB(asked)}`} sub={result(asked)} />
        <RadioCard
          name="deposit-decision"
          checked={choice === 'part'}
          onChange={() => setChoice('part')}
          title="Host keeps part of it"
          sub={partError ? 'Enter the amount below.' : result(part)}
        />
        {choice === 'part' && (
          <Field label="Amount the host keeps (฿)" error={partError} className="ml-4 w-56">
            {(p) => <Input type="number" inputMode="numeric" min={1} step={1} {...p} value={baht} onChange={(e) => setBaht(e.target.value)} />}
          </Field>
        )}
        <RadioCard name="deposit-decision" checked={choice === 'none'} onChange={() => setChoice('none')} title="Everything back to the guest" sub={result(0)} />
      </fieldset>
      <Field label="Note sent to both guest and host" error={noteError}>
        {(p) => <Textarea rows={2} {...p} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      <Button className="self-start px-6" size="lg" loading={decide.isPending} onClick={submit}>
        Confirm decision
      </Button>
    </div>
  );
}
