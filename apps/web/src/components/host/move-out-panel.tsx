'use client';

import {
  MAX_DEPOSIT_ITEM_PHOTOS,
  MAX_DEPOSIT_ITEMS,
  rentHostPayout,
  sendDepositItemsInputSchema,
  toSatang,
  type BookingDto,
  type DepositDto,
  type StayExtensionDto,
} from '@hongwang/shared';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { formatMoment } from '@/components/booking/booking-format';
import { depositBadge, depositNote } from '@/components/booking/deposit-format';
import { DepositItems, DepositLines } from '@/components/booking/deposit-lines';
import { PhotoPicker, usePhotoUploads } from '@/components/booking/photo-picker';
import { Button } from '@/components/ui/button';
import { Badge, Banner, Skeleton } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/field';
import { errorMessage } from '@/lib/api/client';
import { formatDay, formatTHB, pluralize } from '@/lib/format';
import { uploadDepositPhoto, useAcceptLonger, useDeclineLonger, useMoveOut, useSendDepositItems } from '@/lib/queries/move-out';
import { useRentSchedule } from '@/lib/queries/rent';

/** Owner: Bookings & Payments module. "Move-out and deposit" on a monthly reservation (design E5). */
export function MoveOutPanel({ booking: b }: { booking: BookingDto }) {
  const query = useMoveOut(b.id);
  const m = query.data;
  if (query.isLoading) return <Skeleton className="h-48" />;
  if (!m) return query.error ? <p className="m-0 text-danger-ink">{errorMessage(query.error, 'We couldn’t load the move-out details.')}</p> : null;
  const first = b.guest.firstName;
  const d = m.deposit;
  const badge = d && depositBadge(d, 'host');

  return (
    <section aria-labelledby="move-out-title" className="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="move-out-title" className="m-0 text-lg font-semibold">
          {d ? 'Move-out and deposit' : 'Move-out'}
        </h2>
        {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
      </div>
      {m.extension?.status === 'pending' ? (
        <LongerRequest booking={b} extension={m.extension} />
      ) : (
        <p className="m-0 text-ink-2">
          {m.noticeGivenOn
            ? `${first} gave notice on ${formatDay(m.noticeGivenOn)} and moves out on ${formatDay(m.checkOut)}. The dates after that are open for new bookings.`
            : `${b.status === 'completed' ? 'Moved out on' : 'Moves out on'} ${formatDay(m.checkOut)}.`}
        </p>
      )}
      {d && (
        <>
          {d.items.length > 0 && <DepositItems items={d.items} />}
          {d.status !== 'open' && <DepositLines deposit={d} backLabel={`Back to ${first}`} />}
          <p className="m-0 text-ink-2">{depositNote(d, 'host', first)}</p>
          {d.dispute?.message && <blockquote className="m-0 border-l-2 border-line pl-3 text-ink-2">{first}: “{d.dispute.message}”</blockquote>}
          {d.dispute?.note && <blockquote className="m-0 border-l-2 border-line pl-3 text-ink-2">Our team: “{d.dispute.note}”</blockquote>}
          {d.status === 'open' && <ItemsForm booking={b} deposit={d} />}
        </>
      )}
    </section>
  );
}

function LongerRequest({ booking: b, extension: x }: { booking: BookingDto; extension: StayExtensionDto }) {
  const accept = useAcceptLonger(b.id);
  const decline = useDeclineLonger(b.id);
  const rent = useRentSchedule(b.id);
  const monthly = rent.data?.months[0]?.amount;
  const first = b.guest.firstName;
  const busy = accept.isPending || decline.isPending;
  const onError = (err: unknown) => toast.error(errorMessage(err));
  return (
    <div className="flex flex-col gap-3 rounded-card bg-warn-bg p-4 text-warn-ink">
      <p className="m-0">
        <strong className="font-semibold">
          {first} wants to stay until {formatDay(x.until)} ({pluralize(x.months, 'more month', 'more months')}).
        </strong>{' '}
        Same rent and rates{monthly ? `: you get ${formatTHB(rentHostPayout(monthly))} each month` : ''}. Answer by {formatMoment(x.expiresAt)}, or nothing
        changes and the stay ends on {formatDay(b.checkOut)}.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="dark" loading={accept.isPending} disabled={busy} onClick={() => accept.mutate(undefined, { onSuccess: () => toast.success(`${first} stays until ${formatDay(x.until)}`), onError })}>
          Accept
        </Button>
        <Button variant="outline" loading={decline.isPending} disabled={busy} onClick={() => decline.mutate(undefined, { onSuccess: () => toast.success('Declined. Nothing changes.'), onError })}>
          Decline
        </Button>
      </div>
    </div>
  );
}

/** What the form knows about one item. `keys` and `uploading` come from its photo picker. */
interface Draft {
  id: string;
  label: string;
  baht: string;
  reason: string;
  keys: string[];
  uploading: boolean;
}
const newDraft = (): Draft => ({ id: crypto.randomUUID(), label: '', baht: '', reason: '', keys: [], uploading: false });
const satangOf = (d: Draft) => {
  const n = Number(d.baht);
  return d.baht.trim() && Number.isFinite(n) && n > 0 ? toSatang(n) : 0;
};

function ItemsForm({ booking: b, deposit: d }: { booking: BookingDto; deposit: DepositDto }) {
  const [items, setItems] = useState<Draft[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const send = useSendDepositItems(b.id);
  const first = b.guest.firstName;
  const total = items.reduce((sum, i) => sum + satangOf(i), 0);
  const tooMuch = total > d.left;
  const patch = useCallback((id: string, p: Partial<Draft>) => setItems((all) => all.map((i) => (i.id === id ? { ...i, ...p } : i))), []);

  function submit() {
    const input = { items: items.map((i) => ({ label: i.label, amount: satangOf(i), reason: i.reason, photoKeys: i.keys })) };
    const parsed = sendDepositItemsInputSchema.safeParse(input);
    if (!parsed.success) {
      const found: Record<string, string> = {};
      // Keys like "0.label"; the first message for a field wins.
      for (const issue of parsed.error.issues) found[issue.path.slice(1, 3).map(String).join('.')] ??= issue.message;
      setErrors(found);
      return;
    }
    setErrors({});
    if (tooMuch) return;
    send.mutate(parsed.data, { onSuccess: () => toast.success(`Sent to ${first}`), onError: (err) => toast.error(errorMessage(err)) });
  }

  const add = () => setItems((all) => [...all, newDraft()]);
  if (!items.length) {
    return (
      <div className="flex flex-col gap-3">
        <DepositLines deposit={d} backLabel={`Back to ${first}`} />
        <Button variant="outline-dark" className="self-start" onClick={add}>
          Something is damaged or missing
        </Button>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="m-0 text-sm text-muted">Anything you take off the deposit needs a reason and a photo. You can send this once.</p>
      {items.map((item, n) => (
        <ItemFields
          key={item.id}
          bookingId={b.id}
          item={item}
          n={n}
          errors={errors}
          onChange={patch}
          onRemove={() => {
            setErrors({});
            setItems((all) => all.filter((i) => i.id !== item.id));
          }}
        />
      ))}
      {items.length < MAX_DEPOSIT_ITEMS && (
        <Button type="button" variant="outline" className="self-start font-medium" onClick={add}>
          <Plus aria-hidden className="size-4" />
          Add another item
        </Button>
      )}
      <DepositLines
        deposit={{ ...d, items: items.map((i) => ({ label: i.label || 'Item', amount: satangOf(i), reason: '', photos: [] })), itemsTotal: total }}
        backLabel={`Back to ${first}`}
      />
      {tooMuch && (
        <Banner tone="danger">
          The items add up to {formatTHB(total)}, but only {formatTHB(d.left)} of the deposit is left.
        </Banner>
      )}
      <Button type="submit" variant="dark" className="self-start" loading={send.isPending} disabled={tooMuch || items.some((i) => i.uploading)}>
        {items.some((i) => i.uploading) ? 'Uploading photos…' : `Send to ${first}`}
      </Button>
    </form>
  );
}

function ItemFields({
  bookingId,
  item,
  n,
  errors,
  onChange,
  onRemove,
}: {
  bookingId: string;
  item: Draft;
  n: number;
  errors: Record<string, string>;
  onChange: (id: string, p: Partial<Draft>) => void;
  onRemove: () => void;
}) {
  const uploads = usePhotoUploads((file, onProgress) => uploadDepositPhoto(bookingId, file, onProgress), MAX_DEPOSIT_ITEM_PHOTOS);
  const { uploading } = uploads;
  const keys = uploads.keys.join('|');
  useEffect(() => onChange(item.id, { keys: keys ? keys.split('|') : [], uploading }), [onChange, item.id, keys, uploading]);

  return (
    <fieldset className="m-0 flex flex-col gap-3.5 rounded-card border border-line p-4">
      <legend className="px-1 font-semibold">Item {n + 1}</legend>
      <div className="grid gap-3.5 sm:grid-cols-[1fr_160px]">
        <Field label="What is damaged or missing?" error={errors[`${n}.label`]}>
          {(p) => <Input {...p} placeholder="Broken kettle" maxLength={80} value={item.label} onChange={(e) => onChange(item.id, { label: e.target.value })} />}
        </Field>
        <Field label="Amount (฿)" error={errors[`${n}.amount`]}>
          {(p) => <Input {...p} type="number" inputMode="numeric" min={1} step={1} value={item.baht} onChange={(e) => onChange(item.id, { baht: e.target.value })} />}
        </Field>
      </div>
      <Field label="Reason" error={errors[`${n}.reason`]}>
        {(p) => <Input {...p} placeholder="The base no longer heats" maxLength={300} value={item.reason} onChange={(e) => onChange(item.id, { reason: e.target.value })} />}
      </Field>
      <PhotoPicker uploads={uploads} legend="Photos" hint={`at least 1, up to ${MAX_DEPOSIT_ITEM_PHOTOS}`} error={errors[`${n}.photoKeys`]} />
      <Button type="button" variant="link" className="self-start px-0 text-danger-ink" onClick={onRemove}>
        Remove item {n + 1}
      </Button>
    </fieldset>
  );
}
