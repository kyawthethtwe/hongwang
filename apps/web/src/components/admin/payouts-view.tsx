'use client';

import type { AdminPayoutAccountDto, AdminPayoutDto, PayoutStatus } from '@hongwang/shared';
import { format, parseISO } from 'date-fns';
import { Download } from 'lucide-react';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { toast } from 'sonner';
import { PayoutAccountBadge } from '@/components/host/payout-account-form';
import { Button } from '@/components/ui/button';
import { Banner, EmptyState, Skeleton } from '@/components/ui/feedback';
import { Field, Input, Textarea } from '@/components/ui/field';
import { Dialog, DialogFooter, Tabs } from '@/components/ui/overlays';
import { apiFetch, errorMessage } from '@/lib/api/client';
import { downloadCsv } from '@/lib/download';
import { formatStayShort, formatTHB } from '@/lib/format';
import { useAdminAction, useAdminPayoutAccounts, useAdminPayouts } from '@/lib/queries/admin';

const when = (iso: string) => format(parseISO(iso), 'EEE, MMM d, HH:mm');
const th = 'border-b border-line px-3 py-3 font-semibold';
const td = 'border-b border-line-soft px-3 py-3 align-top';

const TABS: { value: PayoutStatus; label: string }[] = [
  { value: 'released', label: 'To send' },
  { value: 'failed', label: 'Failed' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'on_hold', label: 'On hold' },
  { value: 'paid', label: 'Paid' },
];

/** Owner: Admin module. The manual payout driver: check bank accounts, send transfers, record them. */
export function PayoutsView() {
  const [tab, setTab] = useQueryState('status', { defaultValue: 'released' });
  const status = (TABS.some((t) => t.value === tab) ? tab : 'released') as PayoutStatus;
  return (
    <>
      <h1 className="m-0 font-display text-[30px] font-medium tracking-[-0.01em]">Payouts</h1>
      <p className="-mt-2.5 mb-0 text-muted">
        Hosts are paid by bank transfer 24 hours after check-in. Check new bank accounts, send the transfers from the
        bank, then record each one here.
      </p>
      <Banner tone="info" title="Demo:">
        no real money moves. Mark payouts paid with any made-up reference, like DEMO-TRF-0001.
      </Banner>
      <AccountChecks />
      <section aria-labelledby="payout-list-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="payout-list-title" className="m-0 font-display text-xl font-medium">
            Payouts
          </h2>
          {status === 'released' && <ExportButton />}
        </div>
        <Tabs value={status} onValueChange={(v) => void setTab(v)} items={TABS} />
        <PayoutList status={status} />
      </section>
    </>
  );
}

function ExportButton() {
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      await downloadCsv('/admin/payouts/export', `hongwang-bank-transfers-${format(new Date(), 'yyyy-MM-dd')}.csv`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant="outline" onClick={() => void run()} loading={busy}>
      <Download aria-hidden className="size-[18px]" />
      Bank transfer file (CSV)
    </Button>
  );
}

// ---------------------------------------------------------------- bank accounts

function AccountChecks() {
  const accounts = useAdminPayoutAccounts();
  if (accounts.isLoading) return <Skeleton className="h-32" />;
  if (accounts.isError) return <Banner tone="danger">{errorMessage(accounts.error)}</Banner>;
  const waiting = (accounts.data ?? []).filter((a) => a.status === 'pending');
  return (
    <section aria-labelledby="accounts-title" className="flex flex-col gap-3">
      <h2 id="accounts-title" className="m-0 font-display text-xl font-medium">
        Bank accounts to check {waiting.length > 0 && <span className="text-muted">({waiting.length})</span>}
      </h2>
      {waiting.length === 0 ? (
        <p className="m-0 text-muted">No new bank accounts. Changed accounts show up here before their next payout.</p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3 p-0">
          {waiting.map((a) => (
            <li key={a.host.id}>
              <AccountCard account={a} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AccountCard({ account: a }: { account: AdminPayoutAccountDto }) {
  const verify = useAdminAction(() => apiFetch<AdminPayoutAccountDto>(`/admin/payout-accounts/${a.host.id}/verify`, { method: 'POST' }));
  const matches = !!a.idLegalName && a.idLegalName.trim().toLowerCase() === a.accountName.trim().toLowerCase();
  return (
    <div className="flex h-full flex-col gap-2.5 rounded-card border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold">{a.host.name}</span>
        <PayoutAccountBadge status={a.status} />
      </div>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-muted">Bank</dt>
        <dd className="m-0">{a.bankName}</dd>
        <dt className="text-muted">Number</dt>
        <dd className="m-0 font-tabular">{a.accountNumber}</dd>
        <dt className="text-muted">Name</dt>
        <dd className="m-0">{a.accountName}</dd>
        <dt className="text-muted">Name on ID</dt>
        <dd className={matches ? 'm-0 text-brand-ink' : 'm-0 font-medium text-warn-ink'}>
          {a.idLegalName ?? (a.kycStatus === 'verified' ? 'Not on file' : 'ID not verified yet')}
          {a.idLegalName && <span className="sr-only">{matches ? ' (matches)' : ' (differs)'}</span>}
        </dd>
      </dl>
      <p className="m-0 text-[13px] text-muted">Changed {when(a.updatedAt)}</p>
      {verify.isError && (
        <p role="alert" className="m-0 text-sm text-danger-ink">
          {errorMessage(verify.error)}
        </p>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        <Button onClick={() => verify.mutate(undefined)} loading={verify.isPending} disabled={a.kycStatus !== 'verified'}>
          Verify
        </Button>
        <ReasonDialog
          title={`Reject ${a.host.name}’s bank account?`}
          description="The host gets an email asking them to fix it."
          label="What should they fix?"
          placeholder="For example: the account name doesn’t match the ID"
          action="Reject"
          send={(reason) => apiFetch(`/admin/payout-accounts/${a.host.id}/reject`, { method: 'POST', body: { reason } })}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- payouts

function PayoutList({ status }: { status: PayoutStatus }) {
  const list = useAdminPayouts(status);
  if (list.isLoading) return <Skeleton className="h-40" />;
  if (list.isError) return <Banner tone="danger">{errorMessage(list.error)}</Banner>;
  const rows = list.data ?? [];
  if (rows.length === 0) return <EmptyState title="Nothing here">Payouts in this state show up here.</EmptyState>;
  const total = rows.reduce((s, p) => s + p.net, 0);
  return (
    <>
      <p className="m-0 text-sm text-ink-2">
        {rows.length} {rows.length === 1 ? 'payout' : 'payouts'}, {formatTHB(total)} in all
      </p>
      <div className="relative overflow-x-auto rounded-panel border border-line bg-surface px-4">
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-ink-2">
              <th scope="col" className={th}>
                Host
              </th>
              <th scope="col" className={th}>
                Bank
              </th>
              <th scope="col" className={th}>
                Booking
              </th>
              <th scope="col" className={th}>
                {status === 'paid' ? 'Paid' : status === 'released' || status === 'failed' ? 'Released' : 'Releases'}
              </th>
              <th scope="col" className={`${th} text-right`}>
                Send
              </th>
              <th scope="col" className={th}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <PayoutRow key={p.id} p={p} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PayoutRow({ p }: { p: AdminPayoutDto }) {
  const retry = useAdminAction(() => apiFetch(`/admin/payouts/${p.id}/retry`, { method: 'POST' }));
  const date = p.status === 'paid' ? p.paidAt : p.releasedAt ?? p.releaseAt;
  return (
    <tr>
      <td className={td}>
        <span className="font-medium">{p.host.name}</span>
        {p.host.email && <span className="block text-[13px] text-muted">{p.host.email}</span>}
      </td>
      <td className={td}>
        {p.account ? (
          <>
            {p.account.bankName} <span className="font-tabular whitespace-nowrap">•••• {p.account.last4}</span>
            {p.account.status !== 'verified' && (
              <span className="mt-1 block">
                <PayoutAccountBadge status={p.account.status} />
              </span>
            )}
          </>
        ) : (
          <span className="font-medium text-warn-ink">No bank account</span>
        )}
      </td>
      <td className={td}>
        <span className="font-tabular">{p.booking.ref}</span>
        <span className="block text-[13px] text-muted">
          {p.booking.guestName} · {formatStayShort(p.booking.checkIn, p.booking.checkOut)}
        </span>
      </td>
      <td className={td}>
        {date ? when(date) : '–'}
        {p.reference && <span className="block text-[13px] text-muted">Ref. {p.reference}</span>}
        {p.failureReason && <span className="block text-[13px] text-danger-ink">{p.failureReason}</span>}
      </td>
      <td className={`${td} text-right`}>
        <span className="font-semibold font-tabular">{formatTHB(p.net)}</span>
        {p.deducted > 0 && <span className="block text-[13px] text-muted">{formatTHB(p.deducted)} fees off</span>}
      </td>
      <td className={`${td} text-right`}>
        <div className="flex flex-wrap justify-end gap-2">
          {p.status === 'released' && (
            <>
              <MarkPaidDialog p={p} />
              <ReasonDialog
                title="Transfer failed?"
                description={`${p.host.name}’s payout goes to Failed and they get an email to check their bank details.`}
                label="What did the bank say?"
                placeholder="For example: account closed"
                action="Mark failed"
                trigger="Failed"
                send={(reason) => apiFetch(`/admin/payouts/${p.id}/mark-failed`, { method: 'POST', body: { reason } })}
              />
            </>
          )}
          {p.status === 'failed' && (
            <Button variant="outline" onClick={() => retry.mutate(undefined)} loading={retry.isPending}>
              Send again
            </Button>
          )}
        </div>
        {retry.isError && (
          <p role="alert" className="m-0 mt-1 text-sm text-danger-ink">
            {errorMessage(retry.error)}
          </p>
        )}
      </td>
    </tr>
  );
}

function MarkPaidDialog({ p }: { p: AdminPayoutDto }) {
  const [open, setOpen] = useState(false);
  const [reference, setReference] = useState('');
  const pay = useAdminAction((ref: string) => apiFetch(`/admin/payouts/${p.id}/mark-paid`, { method: 'POST', body: { reference: ref } }));
  const verified = p.account?.status === 'verified';
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) pay.reset();
      }}
      title={`Mark ${formatTHB(p.net)} paid?`}
      description={`To ${p.host.name}${p.account ? `, ${p.account.bankName} •••• ${p.account.last4}` : ''}. The host gets an email with the reference.`}
      trigger={<Button disabled={!verified}>Mark paid</Button>}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          pay.mutate(reference.trim(), {
            onSuccess: () => {
              setOpen(false);
              setReference('');
              toast.success(`Recorded ${formatTHB(p.net)} to ${p.host.name}`);
            },
          });
        }}
      >
        <Field label="Bank transfer reference" hint="Demo: any made-up reference, like DEMO-TRF-0001">
          {(f) => <Input {...f} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} autoComplete="off" />}
        </Field>
        {pay.isError && (
          <p role="alert" className="m-0 text-sm text-danger-ink">
            {errorMessage(pay.error)}
          </p>
        )}
        <DialogFooter>
          <Button type="submit" disabled={reference.trim().length < 3} loading={pay.isPending}>
            Mark paid
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

/** A dialog that asks for a reason, then runs an admin action (reject an account, fail a transfer). */
function ReasonDialog({
  title,
  description,
  label,
  placeholder,
  action,
  trigger = action,
  send,
}: {
  title: string;
  description: string;
  label: string;
  placeholder: string;
  action: string;
  trigger?: string;
  send: (reason: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const run = useAdminAction(send);
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) run.reset();
      }}
      title={title}
      description={description}
      trigger={<Button variant="danger-outline">{trigger}</Button>}
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate(reason.trim(), {
            onSuccess: () => {
              setOpen(false);
              setReason('');
            },
          });
        }}
      >
        <Field label={label}>{(f) => <Textarea {...f} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={placeholder} />}</Field>
        {run.isError && (
          <p role="alert" className="m-0 text-sm text-danger-ink">
            {errorMessage(run.error)}
          </p>
        )}
        <DialogFooter>
          <Button type="submit" variant="danger" disabled={reason.trim().length < 3} loading={run.isPending}>
            {action}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
