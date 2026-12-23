'use client';

import { offerPriceError, stayFees, toBaht, toSatang, type BookingDto } from '@hongwang/shared';
import { Tag } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/api/client';
import { formatStayShort, formatTHB, pluralize } from '@/lib/format';
import { useSendOffer } from '@/lib/queries/host';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Dialog, DialogClose, DialogFooter } from '@/components/ui/overlays';

/** "Send special offer" (design C6): one lower price for all the nights of a request. */
export function SpecialOfferDialog({ booking: b }: { booking: BookingDto }) {
  const send = useSendOffer();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const first = b.guest.firstName;
  const nights = pluralize(b.nights, 'night');
  const current = b.pricing.nightsTotal;
  const offer = /^\d+$/.test(value.trim()) ? toSatang(Number(value)) : null;
  const problem = offer === null ? 'Enter a price in whole baht' : offerPriceError(offer, current, b.nights);
  const fees = offer !== null && !problem ? stayFees(offer, b.pricing.cleaningFee) : null;

  function onOpenChange(next: boolean) {
    setOpen(next);
    setError(undefined);
    setValue(b.offer ? String(toBaht(b.offer.nightsTotal)) : '');
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (offer === null || problem) return setError(problem ?? undefined);
    try {
      await send.mutateAsync({ id: b.id, nightsTotal: offer });
      setOpen(false);
      toast.success(`Offer sent. ${first} has 24 hours to accept.`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={b.offer ? 'Change your offer' : `Offer ${first} a lower price`}
      description={`${formatStayShort(b.checkIn, b.checkOut)}, ${nights}. The nights cost ${formatTHB(current)} now.`}
      trigger={
        <Button variant="outline" className="self-start">
          <Tag aria-hidden className="size-4" />
          {b.offer ? 'Change offer' : 'Send special offer'}
        </Button>
      }
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label={`New price for ${b.nights === 1 ? 'the night' : `all ${nights}`} (฿)`} hint="The cleaning fee stays the same." error={error}>
          {(p) => (
            <Input
              {...p}
              autoFocus
              type="number"
              inputMode="numeric"
              min={1}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(undefined);
              }}
              className="min-h-[52px] text-lg font-semibold"
            />
          )}
        </Field>
        <dl aria-live="polite" className="m-0 flex flex-col gap-2 rounded-card bg-canvas px-4 py-3.5">
          <div className="flex justify-between gap-3">
            <dt className="text-ink-2">{first} pays in total</dt>
            <dd className="m-0 font-tabular">
              {fees && <s className="mr-2 text-muted">{formatTHB(b.pricing.total)}</s>}
              {formatTHB(fees?.total ?? b.pricing.total)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 font-semibold">
            <dt>You get</dt>
            <dd className="m-0 font-tabular">{formatTHB(fees?.hostPayout ?? b.pricing.hostPayout)}</dd>
          </div>
        </dl>
        <p className="m-0 text-sm text-ink-2">
          {first} has 24 hours to accept. The dates aren’t held until then, so other guests can still book them. You can change the offer or decline while
          you wait.
        </p>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Not now</Button>
          </DialogClose>
          <Button type="submit" loading={send.isPending}>
            Send offer
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
