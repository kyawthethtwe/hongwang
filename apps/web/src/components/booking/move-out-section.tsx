'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { disputeDepositInputSchema, lastMonthRent, todayInBangkok, type BookingDto, type DepositDto, type DisputeDepositInput, type MoveOutDto } from '@hongwang/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge, Banner, Skeleton } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/field';
import { errorMessage } from '@/lib/api/client';
import { formErrorMap } from '@/lib/auth/form';
import { formatDay, formatTHB, pluralize } from '@/lib/format';
import { useAgreeDeposit, useAskLonger, useDisputeDeposit, useGiveNotice, useMoveOut } from '@/lib/queries/move-out';
import { useRentSchedule } from '@/lib/queries/rent';
import { formatMoment } from './booking-format';
import { depositBadge, depositNote } from './deposit-format';
import { DepositItems, DepositLines } from './deposit-lines';
import { rentPeriod } from './rent-format';

const panel = 'flex flex-col gap-3.5 rounded-card bg-canvas p-4';

/** Owner: Bookings & Payments module. "Moving out" on a monthly trip (design E3): leave early, stay longer, the deposit. */
export function MoveOutSection({ booking: b }: { booking: BookingDto }) {
  const query = useMoveOut(b.id);
  const [open, setOpen] = useState<'longer' | 'leave' | null>(null);
  const m = query.data;
  if (query.isLoading) return <Skeleton className="h-48" />;
  if (!m) return query.error ? <p className="m-0 text-danger-ink">{errorMessage(query.error, 'We couldn’t load your move-out details.')}</p> : null;

  const today = todayInBangkok();
  const over = b.status === 'completed' || today >= m.checkOut;
  const by = b.unlocked ? ` by ${b.unlocked.checkOutBy}` : '';
  const close = () => setOpen(null);

  return (
    <section aria-labelledby="move-out-title" className="flex flex-col gap-4">
      <h2 id="move-out-title" className="m-0 font-display text-xl font-medium">
        Moving out
      </h2>
      <p className="m-0 text-ink-2">
        {over ? (
          `Your stay ended on ${formatDay(m.checkOut)}.`
        ) : m.noticeGivenOn ? (
          <>
            You gave notice on {formatDay(m.noticeGivenOn)}. Your stay now ends on <strong className="font-semibold text-ink">{formatDay(m.checkOut)}</strong>
            {by}.
          </>
        ) : (
          <>
            Your stay ends on <strong className="font-semibold text-ink">{formatDay(m.checkOut)}</strong>
            {by}.{!over && today < b.checkIn ? ' Once you’ve moved in, you can ask to stay longer or leave early here.' : ''}
          </>
        )}
      </p>
      {!over && !m.noticeGivenOn && <ExtensionNote moveOut={m} host={b.host.firstName} />}

      {open === 'longer' && m.longer ? (
        <LongerForm booking={b} longer={m.longer} onClose={close} />
      ) : open === 'leave' && m.leave ? (
        <LeaveForm booking={b} moveOut={m} leave={m.leave} onClose={close} />
      ) : (
        (m.longer || m.leave) && (
          <div className="flex flex-wrap gap-2">
            {m.longer && (
              <Button variant="outline-dark" onClick={() => setOpen('longer')}>
                Ask to stay longer
              </Button>
            )}
            {m.leave && (
              <Button variant="outline" onClick={() => setOpen('leave')}>
                Leave early
              </Button>
            )}
          </div>
        )
      )}

      {m.deposit && <DepositCard booking={b} deposit={m.deposit} />}
    </section>
  );
}

function ExtensionNote({ moveOut: m, host }: { moveOut: MoveOutDto; host: string }) {
  const x = m.extension;
  if (x?.status === 'pending') {
    return (
      <Banner tone="info" title={`You asked to stay until ${formatDay(x.until)}.`}>
        Waiting for {host}, who has until {formatMoment(x.expiresAt)} to answer. Nothing changes until they accept.
      </Banner>
    );
  }
  if (x?.status === 'declined' || x?.status === 'expired') {
    return (
      <Banner tone="info" title={x.status === 'declined' ? `${host} can’t extend your stay.` : `${host} didn’t answer in 24 hours.`}>
        Your stay still ends on {formatDay(m.checkOut)}.
      </Banner>
    );
  }
  return null;
}

function LongerForm({ booking: b, longer, onClose }: { booking: BookingDto; longer: NonNullable<MoveOutDto['longer']>; onClose: () => void }) {
  const [months, setMonths] = useState(longer.options[0]!.months);
  const ask = useAskLonger(b.id);
  const host = b.host.firstName;
  // The free lengths can change while the form is open.
  const chosen = longer.options.some((o) => o.months === months) ? months : longer.options[0]!.months;
  return (
    <form
      className={panel}
      onSubmit={(e) => {
        e.preventDefault();
        ask.mutate(
          { months: chosen },
          {
            onSuccess: () => {
              onClose();
              toast.success(`Sent to ${host}`);
            },
            onError: (err) => toast.error(errorMessage(err)),
          },
        );
      }}
    >
      <Field label="Stay until" hint={`Same rent and rates. ${host} has 24 hours to answer, and nothing changes until they accept.`} className="max-w-md">
        {(p) => (
          <Select {...p} value={chosen} onChange={(e) => setMonths(Number(e.target.value))}>
            {longer.options.map((o) => (
              <option key={o.months} value={o.months}>
                {formatDay(o.until)} ({pluralize(o.months, 'more month', 'more months')})
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={ask.isPending}>
          Send to {host}
        </Button>
      </div>
    </form>
  );
}

function LeaveForm({
  booking: b,
  moveOut: m,
  leave,
  onClose,
}: {
  booking: BookingDto;
  moveOut: MoveOutDto;
  leave: NonNullable<MoveOutDto['leave']>;
  onClose: () => void;
}) {
  const [day, setDay] = useState(leave.earliest);
  const notice = useGiveNotice(b.id);
  const rent = useRentSchedule(b.id);
  const valid = !!day && day >= leave.earliest && day <= leave.latest;
  const last = valid ? rent.data?.months.find((r) => r.start < day && day <= r.end) : undefined;
  const charge = last && lastMonthRent(last, day);
  const paidAhead = leave.earliest === leave.paidUntil;

  return (
    <form
      className={panel}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        notice.mutate(
          { moveOut: day },
          {
            onSuccess: () => {
              onClose();
              toast.success('You gave notice');
            },
            onError: (err) => toast.error(errorMessage(err)),
          },
        );
      }}
    >
      <p className="m-0">
        {paidAhead
          ? `You’ve paid until ${formatDay(leave.paidUntil)}, so that’s the earliest you can leave.`
          : `Leaving early needs 30 days’ notice, so the earliest you can go is ${formatDay(leave.earliest)}.`}
      </p>
      <Field
        label="Move out on"
        className="max-w-xs"
        error={valid ? undefined : `Choose a day from ${formatDay(leave.earliest)} to ${formatDay(leave.latest)}`}
      >
        {(p) => <Input type="date" {...p} value={day} min={leave.earliest} max={leave.latest} onChange={(e) => setDay(e.target.value)} />}
      </Field>
      {last && charge && (
        <p className="m-0 text-ink-2">
          {last.status === 'paid' ? (
            `Your last month, ${rentPeriod(last)}, is already paid.`
          ) : (
            <>
              Last month, {rentPeriod({ start: last.start, end: day })}:{' '}
              <strong className="font-semibold text-ink">
                {formatTHB(charge.amount)} for {pluralize(charge.days, 'day')}
              </strong>
              {charge.amount < last.amount ? ` instead of ${formatTHB(last.amount)}` : ''}.
            </>
          )}
        </p>
      )}
      <p className="m-0 text-sm text-muted">
        We tell {b.host.firstName} right away, and you can’t take it back.
        {m.extension?.status === 'pending' ? ' It also withdraws your request to stay longer.' : ''}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Keep my dates
        </Button>
        <Button type="submit" variant="danger" loading={notice.isPending} disabled={!valid}>
          Give notice
        </Button>
      </div>
    </form>
  );
}

function DepositCard({ booking: b, deposit: d }: { booking: BookingDto; deposit: DepositDto }) {
  const badge = depositBadge(d, 'guest');
  return (
    <section aria-labelledby="deposit-title" className={panel}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="deposit-title" className="m-0 font-display text-lg font-medium">
          {d.status === 'proposed' ? `${b.host.firstName} asked to keep ${formatTHB(d.itemsTotal)}` : 'Your deposit'}
        </h3>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>
      {d.items.length > 0 && <DepositItems items={d.items} />}
      <DepositLines deposit={d} backLabel="Back to you" />
      <p className="m-0 text-ink-2">{depositNote(d, 'guest', b.host.firstName)}</p>
      {d.dispute?.note && <blockquote className="m-0 border-l-2 border-line pl-3 text-ink-2">{d.dispute.note}</blockquote>}
      {d.status === 'proposed' && <DepositAnswerForm booking={b} />}
    </section>
  );
}

function DepositAnswerForm({ booking: b }: { booking: BookingDto }) {
  const [asking, setAsking] = useState(false);
  const agree = useAgreeDeposit(b.id);
  const dispute = useDisputeDeposit(b.id);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DisputeDepositInput>({ resolver: zodResolver(disputeDepositInputSchema, formErrorMap), defaultValues: { message: '' } });

  if (!asking) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button
          loading={agree.isPending}
          onClick={() => agree.mutate(undefined, { onSuccess: () => toast.success('Deposit settled'), onError: (e) => toast.error(errorMessage(e)) })}
        >
          Agree
        </Button>
        <Button variant="outline" disabled={agree.isPending} onClick={() => setAsking(true)}>
          Ask our team to look
        </Button>
      </div>
    );
  }
  const onSubmit = handleSubmit((values) =>
    dispute.mutate(values, { onSuccess: () => toast.success('Sent to our team'), onError: (e) => toast.error(errorMessage(e)) }),
  );
  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-3">
      <Field label="What don’t you agree with?" hint={`Our team and ${b.host.firstName} can read this.`} error={errors.message?.message}>
        {(p) => <Textarea rows={4} {...p} {...register('message')} />}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => setAsking(false)}>
          Back
        </Button>
        <Button type="submit" loading={dispute.isPending}>
          Send to our team
        </Button>
      </div>
    </form>
  );
}
