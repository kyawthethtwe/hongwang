'use client';

import {
  addDays,
  ERROR_CODES,
  moveOutDate,
  quoteMonthlyStay,
  todayInBangkok,
  type IsoDate,
  type ListingDetailDto,
  type MonthlyQuoteInput,
  type MonthlyTermsDto,
  type QuoteReason,
} from '@hongwang/shared';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryStates } from 'nuqs';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DayCalendar } from '@/components/search/day-calendar';
import { addMonthsIso } from '@/components/search/dates';
import { stayParsers } from '@/components/search/search-params';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { Label, Textarea } from '@/components/ui/field';
import { Dialog } from '@/components/ui/overlays';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { ApiError, errorMessage } from '@/lib/api/client';
import { loginHref } from '@/lib/auth/next-path';
import { useSession } from '@/lib/auth/session';
import { formatDay, formatTHB, pluralize } from '@/lib/format';
import { isRetryableCreateError, useCreateMonthlyBooking, useMonthlyQuote } from '@/lib/queries/bookings';
import { cn } from '@/lib/utils';
import { reasonMessage } from './booking-format';
import { signFor, StaySign } from './stay-sign';
import { useInView } from './reserve-card';
import { useDebounced } from './use-now';

type MonthlyListing = ListingDetailDto & { monthly: MonthlyTermsDto };

export interface MonthlyReserveCardProps {
  listing: MonthlyListing;
  initialMoveIn?: IsoDate;
  initialMonths?: number;
  initialGuests?: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), Math.max(lo, hi));

/**
 * Owner: Bookings & Payments module. The listing page's card for a monthly stay (design E2): move-in,
 * length, guests, the first payment, and Request to book (POST /bookings/monthly). Monthly stays are
 * always requests. State goes back to ?moveIn&months&guests, like the nightly card's dates.
 */
export function MonthlyReserveCard({ listing, initialMoveIn, initialMonths, initialGuests }: MonthlyReserveCardProps) {
  const form = useMonthlyForm(listing, initialMoveIn ?? null, initialMonths, initialGuests);
  const cardRef = useRef<HTMLDivElement>(null);
  const cardInView = useInView(cardRef);
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <>
      <div ref={cardRef} className="flex flex-col gap-4 rounded-sheet border border-line-card bg-surface p-6 shadow-float">
        <MonthlyForm form={form} where="card" />
      </div>
      <p className="m-0 mx-1 mt-3.5 text-[13px] text-muted">
        The rent is locked for your whole stay. Electricity and water are paid to {listing.host.firstName} directly.
      </p>

      {!cardInView && !sheetOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-3 border-t border-line bg-surface px-4 py-3 shadow-float lg:hidden">
          <div className="min-w-0">
            <p className="m-0">
              <span className="text-xl font-semibold">{formatTHB(listing.monthly.price)}</span>{' '}
              <span className="text-ink-2">month</span>
            </p>
            <p className="m-0 truncate text-[13px] text-muted">
              {form.moveIn ? `Move in ${formatDay(form.moveIn)} · ${pluralize(form.months, 'month')}` : 'Add a move-in day'}
            </p>
          </div>
          <Button size="lg" onClick={() => setSheetOpen(true)}>
            Request to book
          </Button>
        </div>
      )}

      <Dialog open={sheetOpen} onOpenChange={setSheetOpen} title="Request a monthly stay" description={listing.title}>
        <MonthlyForm form={form} where="sheet" />
      </Dialog>
    </>
  );
}

// ---------------------------------------------------------------- state

function useMonthlyForm(listing: MonthlyListing, initialMoveIn: IsoDate | null, initialMonths?: number, initialGuests?: number) {
  const terms = listing.monthly;
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const { user, isLoading: sessionLoading } = useSession();
  const [, setUrl] = useQueryStates(stayParsers, { history: 'replace', scroll: false });

  const [moveIn, setMoveInState] = useState<IsoDate | null>(initialMoveIn);
  const [months, setMonthsState] = useState(() => clamp(initialMonths ?? terms.minMonths, terms.minMonths, terms.maxMonths));
  const [guests, setGuestsState] = useState(() => clamp(initialGuests ?? 1, 1, listing.maxGuests));
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [requestSent, setRequestSent] = useState<{ id: string } | null>(null);
  const [pickerFor, setPickerFor] = useState<FormPlace | null>(null);

  useEffect(() => setMoveInState(initialMoveIn), [initialMoveIn]);

  const setMoveIn = (d: IsoDate | null) => {
    setMoveInState(d);
    setError(null);
    setPickerFor(null);
    void setUrl({ moveIn: d });
  };
  const setMonths = (n: number) => {
    setMonthsState(n);
    setError(null);
    void setUrl({ months: n });
  };
  const setGuests = (n: number) => {
    setGuestsState(n);
    setError(null);
    void setUrl({ guests: n });
  };

  // The price doesn't depend on the day, so it's shown before a move-in is picked; the API decides availability.
  const quote = useMemo(() => quoteMonthlyStay(terms, moveIn ?? todayInBangkok(), months), [terms, moveIn, months]);
  const quoteInput = useDebounced<MonthlyQuoteInput | null>(
    useMemo(() => (moveIn ? { listingId: listing.id, moveIn, months, guests } : null), [listing.id, moveIn, months, guests]),
    250,
  );
  const check = useMonthlyQuote(moveIn ? quoteInput : null);
  const checkMatches =
    !!check.data && !!quoteInput && quoteInput.moveIn === moveIn && quoteInput.months === months && quoteInput.guests === guests;
  const reasons: QuoteReason[] = checkMatches ? check.data.reasons : [];
  const bookable = checkMatches && check.data.available;

  const create = useCreateMonthlyBooking();
  const attempt = useRef<{ stay: string; key: string } | null>(null);

  const currentUrl = () => {
    const qs = new URLSearchParams({ stay: 'monthly', months: String(months), guests: String(guests) });
    if (moveIn) qs.set('moveIn', moveIn);
    return `${pathname}?${qs.toString()}`;
  };

  async function submit(where: FormPlace) {
    setError(null);
    if (!moveIn) {
      setPickerFor(where);
      return;
    }
    if (!user) {
      router.push(loginHref(currentUrl()));
      return;
    }
    if (!message.trim()) {
      setError(`Add a short message so ${listing.host.firstName} knows who’s moving in.`);
      return;
    }
    const stayKey = `${listing.id}|${moveIn}|${months}|${guests}`;
    if (attempt.current?.stay !== stayKey) attempt.current = { stay: stayKey, key: crypto.randomUUID() };
    try {
      const booking = await create.mutateAsync({
        input: { listingId: listing.id, moveIn, months, guests, message: message.trim() },
        idempotencyKey: attempt.current.key,
      });
      attempt.current = null;
      if (booking.status === 'requested') setRequestSent({ id: booking.id });
      else router.push(`/trips/${booking.id}`);
    } catch (err) {
      if (!isRetryableCreateError(err)) attempt.current = null;
      if (err instanceof ApiError && err.code === ERROR_CODES.datesUnavailable) {
        setError('Someone just booked part of this stay. Please pick another move-in day.');
        void qc.invalidateQueries({ queryKey: ['bookings', 'quote', listing.id] });
      } else if (err instanceof ApiError && err.status === 401) {
        router.push(loginHref(currentUrl()));
      } else {
        setError(errorMessage(err));
      }
    }
  }

  return {
    listing,
    terms,
    moveIn,
    setMoveIn,
    months,
    setMonths,
    guests,
    setGuests,
    message,
    setMessage,
    quote,
    check,
    checkMatches,
    reasons,
    bookable,
    error,
    requestSent,
    pickerFor,
    setPickerFor,
    submit,
    submitting: create.isPending,
    signedOut: !sessionLoading && !user,
  };
}

type MonthlyFormState = ReturnType<typeof useMonthlyForm>;
type FormPlace = 'card' | 'sheet';

// ---------------------------------------------------------------- view

function MonthlyForm({ form, where }: { form: MonthlyFormState; where: FormPlace }) {
  const { listing, terms, quote } = form;
  const id = useId();
  const host = listing.host.firstName;
  const later = form.months - 1;

  if (form.requestSent) {
    return (
      <div role="status" className="flex flex-col gap-3">
        <CheckCircle2 aria-hidden className="size-8 text-brand" />
        <h2 className="m-0 font-display text-xl font-medium">Request sent to {host}</h2>
        <p className="m-0 text-ink-2">
          {host} has 24 hours to answer. You haven’t been charged. If they accept, you’ll have 24 hours to pay{' '}
          {formatTHB(quote.firstPayment)}: the first month{quote.deposit ? ' and the deposit' : ''}.
        </p>
        <Button asChild size="lg" block>
          <Link href={`/trips/${form.requestSent.id}`}>View your request</Link>
        </Button>
      </div>
    );
  }

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="m-0">
            <span className="text-[28px] leading-tight font-semibold tracking-[-0.01em]">{formatTHB(terms.price)}</span>{' '}
            <span className="text-ink-2">month</span>
          </p>
          <Badge tone="brand">Monthly</Badge>
        </div>
        {form.moveIn && (
          <StaySign free={form.checkMatches ? signFor(form.reasons) : undefined} className={cn(where === 'card' && '-mt-11')} />
        )}
      </div>

      <MoveInAndLength form={form} where={where} />

      {form.moveIn && (
        <p className="-mt-1 mb-0 text-sm text-ink-2">
          Move out {formatDay(moveOutDate(form.moveIn, form.months))} · {pluralize(form.months, 'month')}
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-message`}>Message to {host}</Label>
        <Textarea
          id={`${id}-message`}
          rows={3}
          maxLength={1000}
          value={form.message}
          onChange={(e) => form.setMessage(e.target.value)}
          placeholder={`Say hello and tell ${host} who’s moving in and why`}
        />
      </div>

      <Button
        size="xl"
        block
        className="min-h-[52px] text-base"
        loading={form.submitting}
        disabled={!!form.moveIn && !form.signedOut && !form.bookable}
        onClick={() => void form.submit(where)}
      >
        {form.moveIn ? 'Request to book' : 'Choose a move-in day'}
      </Button>
      <p className="-mt-1 mb-0 text-center text-[13px] text-ink-2">
        {host} replies within 24 hours. Nothing is charged until they accept.
      </p>

      {form.error && (
        <p role="alert" className="m-0 rounded-field bg-danger-bg px-3.5 py-2.5 text-sm font-medium text-danger-ink">
          {form.error}
        </p>
      )}
      {form.reasons.length > 0 && (
        <ul role="alert" className="m-0 flex list-none flex-col gap-1 rounded-field bg-warn-bg px-3.5 py-2.5 text-sm text-warn-ink">
          {form.reasons.map((r) => (
            <li key={r}>
              {r === 'unavailable'
                ? 'Part of this stay is already booked. Try another move-in day or a shorter stay.'
                : r === 'advance_notice' || r === 'booking_window'
                  ? reasonMessage(r, listing).replace('check-in', 'move-in')
                  : reasonMessage(r, listing)}
            </li>
          ))}
        </ul>
      )}

      <dl className={cn('m-0 flex flex-col gap-2 border-t border-line pt-4', form.check.isFetching && 'opacity-60')}>
        <Line label="First month" value={formatTHB(quote.rent)} />
        <Line
          label={quote.depositMonths ? `Deposit (${pluralize(quote.depositMonths, 'month')})` : 'Deposit'}
          value={quote.deposit ? formatTHB(quote.deposit) : 'None'}
        />
        <Line label="Due when accepted" value={formatTHB(quote.firstPayment)} strong />
      </dl>
      <p className="m-0 text-sm text-muted">
        {later > 0 ? `Then ${pluralize(later, 'more month')} of ${formatTHB(quote.rent)}, due the day each month starts. ` : ''}
        Electricity and water are paid to the host directly.
      </p>
    </>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'border-t border-line pt-2 font-semibold')}>
      <dt className={strong ? '' : 'text-ink-2'}>{label}</dt>
      <dd className="m-0">{value}</dd>
    </div>
  );
}

function MoveInAndLength({ form, where }: { form: MonthlyFormState; where: FormPlace }) {
  const { listing, terms } = form;
  const open = form.pickerFor === where;
  const setOpen = (o: boolean) => form.setPickerFor(o ? where : null);
  const id = useId();
  const today = todayInBangkok();
  const firstDay = addDays(today, Math.max(1, listing.advanceNoticeDays));
  const lengths = Array.from({ length: terms.maxMonths - terms.minMonths + 1 }, (_, i) => terms.minMonths + i);

  const caption = 'text-xs font-semibold text-ink-2';
  const select = '-ml-1 min-h-6 w-full cursor-pointer border-0 bg-transparent p-0 text-[15px] text-ink focus:outline-none';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="overflow-hidden rounded-card border border-line-strong">
        <PopoverAnchor asChild>
          <div className="grid grid-cols-2 border-b border-line-strong">
            <button
              type="button"
              className="flex min-h-[60px] w-full cursor-pointer flex-col items-start justify-center border-0 border-r border-line-strong bg-transparent px-3.5 py-2.5 text-left"
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={() => setOpen(true)}
            >
              <span className={caption}>Move in</span>
              <span className={form.moveIn ? 'text-ink' : 'text-placeholder'}>{form.moveIn ? formatDay(form.moveIn) : 'Add date'}</span>
            </button>
            <label htmlFor={`${id}-months`} className="flex flex-col justify-center px-3.5 py-2.5">
              <span className={caption}>How long</span>
              <select id={`${id}-months`} value={form.months} onChange={(e) => form.setMonths(Number(e.target.value))} className={select}>
                {lengths.map((n) => (
                  <option key={n} value={n}>
                    {pluralize(n, 'month')}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </PopoverAnchor>
        <label htmlFor={`${id}-guests`} className="flex flex-col px-3.5 py-2.5">
          <span className={caption}>Guests</span>
          <select id={`${id}-guests`} value={form.guests} onChange={(e) => form.setGuests(Number(e.target.value))} className={select}>
            {Array.from({ length: Math.max(1, listing.maxGuests) }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {pluralize(n, 'guest')}
              </option>
            ))}
          </select>
        </label>
      </div>
      <PopoverContent align="start" aria-label="Choose a move-in day" className="w-[min(360px,calc(100vw-32px))]">
        <p className="m-0 mb-2 text-sm text-ink-2">
          {terms.minMonths > 1 ? `The shortest stay here is ${pluralize(terms.minMonths, 'month')}.` : 'Pick your move-in day.'}
        </p>
        <DayCalendar value={form.moveIn} onChange={form.setMoveIn} minDate={firstDay} maxDate={addMonthsIso(today, listing.bookingWindowMonths)} />
        <div className="mt-2 flex justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => form.setMoveIn(null)}>
            Clear
          </Button>
          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
            Close
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
