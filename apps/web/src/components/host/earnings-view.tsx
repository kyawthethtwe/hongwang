'use client';

import { PAYOUT_STATUS_LABELS, todayInBangkok, type EarningsDto, type HostPayoutDto, type PayoutStatus } from '@hongwang/shared';
import { format, parseISO } from 'date-fns';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge, Banner } from '@/components/ui/feedback';
import { Dialog, Tabs } from '@/components/ui/overlays';
import { PageTitle, Stat } from '@/components/ui/surfaces';
import { errorMessage } from '@/lib/api/client';
import { downloadCsv } from '@/lib/download';
import { formatDay, formatStayShort, formatTHB, pluralize } from '@/lib/format';
import { useEarnings } from '@/lib/queries/payouts';
import { PayoutAccountBadge, PayoutAccountForm } from './payout-account-form';
import { PageSkeleton, QueryError } from './query-state';

const th = 'border-b border-line px-3 py-3 font-semibold';
const td = 'border-b border-line-soft px-3 py-3.5 align-top';

const TONE: Record<PayoutStatus, React.ComponentProps<typeof Badge>['tone']> = {
  scheduled: 'info',
  on_hold: 'warn',
  released: 'info',
  paid: 'brand',
  failed: 'danger',
  cancelled: 'neutral',
};

/** Bangkok day of an instant: release and payment times are moments, the table shows days. */
const bangkokDay = (iso: string) => formatDay(todayInBangkok(new Date(iso)));

/** Earnings and payouts (design C7), from the payout ledger. */
export function EarningsView() {
  const { data, error, isLoading, refetch } = useEarnings();
  const [tab, setTab] = useState<'upcoming' | 'paid'>('upcoming');
  const [exporting, setExporting] = useState(false);

  async function exportCsv() {
    setExporting(true);
    try {
      await downloadCsv('/host/earnings/export', 'hongwang-payouts.csv');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Earnings</PageTitle>
        <Button variant="outline" onClick={() => void exportCsv()} loading={exporting} disabled={!data}>
          <Download aria-hidden className="size-[18px]" />
          Export CSV
        </Button>
      </div>
      {isLoading ? (
        <PageSkeleton rows={2} />
      ) : error || !data ? (
        <QueryError error={error} retry={() => void refetch()} what="your earnings" />
      ) : (
        <>
          <Notices data={data} />
          <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(240px,1fr))] sm:gap-4">
            <Stat
              label="Upcoming payouts"
              value={formatTHB(data.upcoming.amount)}
              sub={
                data.upcoming.count === 0
                  ? 'No payouts on the way'
                  : data.upcoming.nextReleaseAt
                    ? `${pluralize(data.upcoming.count, 'stay')}, next one ${bangkokDay(data.upcoming.nextReleaseAt)}`
                    : `${pluralize(data.upcoming.count, 'stay')}, waiting to be sent`
              }
            />
            <Stat
              label={`Paid out in ${format(parseISO(`${data.paidThisMonth.month}-01`), 'MMMM')}`}
              value={formatTHB(data.paidThisMonth.amount)}
              sub={pluralize(data.paidThisMonth.count, 'payout')}
            />
            <AccountCard account={data.account} />
          </section>
          <section aria-labelledby="payouts-title" className="rounded-panel border border-line bg-surface px-[22px] pt-4 pb-5">
            <h2 id="payouts-title" className="sr-only">
              Payouts
            </h2>
            <Tabs
              value={tab}
              onValueChange={(v) => setTab(v as 'upcoming' | 'paid')}
              items={[
                { value: 'upcoming', label: 'Upcoming', count: data.upcomingPayouts.length },
                { value: 'paid', label: 'Paid' },
              ]}
            />
            <PayoutTable rows={tab === 'upcoming' ? data.upcomingPayouts : data.paidPayouts} paid={tab === 'paid'} />
            <p className="m-0 mt-3.5 text-[13px] text-muted">
              Payouts release 24 hours after check-in and usually reach your bank within 1–2 business days. If a guest
              reports a problem, that payout waits until support decides.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function Notices({ data }: { data: EarningsDto }) {
  const failed = data.upcomingPayouts.filter((p) => p.status === 'failed');
  return (
    <>
      {!data.account && (
        <Banner tone="warn" title="Add a bank account to get paid.">
          Payouts wait here until you do.
        </Banner>
      )}
      {data.account?.status === 'rejected' && (
        <Banner tone="danger" title="Please fix your bank details.">
          {data.account.rejectReason}
        </Banner>
      )}
      {failed.length > 0 && (
        <Banner tone="danger" title={`${pluralize(failed.length, 'payout')} came back from the bank.`}>
          Check your bank details; we’ll send {failed.length === 1 ? 'it' : 'them'} again.
        </Banner>
      )}
      {data.feesOwed > 0 && (
        <Banner tone="info">{formatTHB(data.feesOwed)} in cancellation fees comes off your next payout.</Banner>
      )}
    </>
  );
}

/** Design C7's "Payout account" tile; change opens the bank form. */
function AccountCard({ account }: { account: EarningsDto['account'] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-1 rounded-card border border-line bg-surface px-4 py-3.5 max-sm:col-span-2 sm:p-5">
      <p className="m-0 text-sm font-medium text-ink-2">Payout account</p>
      {account ? (
        <>
          <p className="m-0 text-lg font-semibold">
            {account.bankName} <span className="font-tabular whitespace-nowrap">•••• {account.last4}</span>
          </p>
          <PayoutAccountBadge status={account.status} className="self-start" />
        </>
      ) : (
        <p className="m-0 text-lg font-semibold">Not added yet</p>
      )}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={account ? 'Change bank account' : 'Add a bank account'}
        description="Payouts are sent here as bank transfers in Thai baht."
        trigger={
          <Button variant="link" className="self-start px-0">
            {account ? 'Change' : 'Add bank account'}
          </Button>
        }
      >
        <PayoutAccountForm
          account={account}
          submitLabel="Save bank account"
          onSaved={(saved) => {
            setOpen(false);
            toast.success(saved.status === 'verified' ? 'Bank account saved.' : 'Saved. We’ll check it before your next payout.');
          }}
        />
      </Dialog>
    </div>
  );
}

function PayoutTable({ rows, paid }: { rows: HostPayoutDto[]; paid: boolean }) {
  if (rows.length === 0) {
    return (
      <p className="m-0 py-6 text-muted">
        {paid ? (
          'Paid payouts show up here.'
        ) : (
          <>
            Payouts appear here once a guest’s payment is confirmed. See <Link href="/host">Today</Link> for requests.
          </>
        )}
      </p>
    );
  }
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-sm">
        <thead>
          <tr className="text-left text-ink-2">
            <th scope="col" className={`${th} pl-0`}>
              {paid ? 'Paid on' : 'Releases on'}
            </th>
            <th scope="col" className={th}>
              Guest
            </th>
            <th scope="col" className={th}>
              Listing
            </th>
            <th scope="col" className={th}>
              Stay
            </th>
            <th scope="col" className={th}>
              Status
            </th>
            <th scope="col" className={`${th} pr-0 text-right`}>
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td className={`${td} pl-0 font-medium`}>{bangkokDay(paid ? p.paidAt! : p.releaseAt)}</td>
              <td className={td}>
                <Link href={`/host/reservations/${p.booking.id}`}>{p.booking.guestName}</Link>
              </td>
              <td className={td}>{p.booking.listingTitle}</td>
              <td className={td}>
                {p.rentMonth ? (
                  <>
                    Rent, {formatStayShort(p.rentMonth.start, p.rentMonth.end)}
                    <span className="block text-[13px] text-muted">Month {p.rentMonth.seq}</span>
                  </>
                ) : p.fromDeposit ? (
                  <>
                    Damage, from the deposit
                    <span className="block text-[13px] text-muted">No host fee</span>
                  </>
                ) : (
                  formatStayShort(p.booking.checkIn, p.booking.checkOut)
                )}
              </td>
              <td className={td}>
                <Badge tone={TONE[p.status]} className="text-[13px]">
                  {PAYOUT_STATUS_LABELS[p.status]}
                </Badge>
                {p.failureReason && <span className="mt-1 block text-[13px] text-danger-ink">{p.failureReason}</span>}
                {paid && p.reference && <span className="mt-1 block text-[13px] text-muted">Ref. {p.reference}</span>}
              </td>
              <td className={`${td} pr-0 text-right`}>
                <span className="font-semibold font-tabular">{formatTHB(p.net)}</span>
                {p.deducted > 0 && (
                  <span className="block text-[13px] text-muted">
                    {formatTHB(p.amount)} less {formatTHB(p.deducted)} fees
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
