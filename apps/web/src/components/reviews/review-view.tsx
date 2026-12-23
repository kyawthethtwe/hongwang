'use client';

import {
  REVIEW_CATEGORY_LABELS,
  reviewCategoriesFor,
  type ReviewCategories,
  type ReviewContentDto,
  type ReviewStateDto,
} from '@hongwang/shared';
import { ChevronLeft, Eye } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { ListingImage, tintFor } from '@/components/listings/listing-image';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/field';
import { Banner, Skeleton } from '@/components/ui/feedback';
import { ApiError, errorMessage } from '@/lib/api/client';
import { formatDay, formatStay } from '@/lib/format';
import { useReviewState, useSaveReview, useSubmitReview } from '@/lib/queries/reviews';
import { StarInput, StarRow } from './stars';

/** Owner: Reviews module. Write and read a stay's reviews (design B4), for the guest or the host. */
export function ReviewView({ bookingId, backHref, backLabel }: { bookingId: string; backHref: string; backLabel: string }) {
  const state = useReviewState(bookingId);
  const [editing, setEditing] = useState(false);
  const back = (
    <Link href={backHref} className="inline-flex min-h-11 items-center gap-1.5 self-start font-medium no-underline">
      <ChevronLeft aria-hidden className="size-[18px]" />
      {backLabel}
    </Link>
  );

  if (state.isLoading) {
    return (
      <div className="flex flex-col gap-6" aria-busy>
        {back}
        <Skeleton className="h-20 w-2/3" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  const s = state.data;
  if (!s) {
    const missing = state.error instanceof ApiError && state.error.status === 404;
    return (
      <div className="flex flex-col gap-6">
        {back}
        <Banner tone="danger" title={missing ? 'We couldn’t find this stay' : 'We couldn’t load this review'}>
          {missing ? 'It may belong to another account.' : errorMessage(state.error)}
        </Banner>
      </div>
    );
  }

  const other = s.other.firstName;
  const lastDay = formatDay(s.lastDay);
  const submitted = !!s.mine?.submittedAt;
  return (
    <div className="flex flex-col gap-6">
      {back}
      <div className="flex items-center gap-4">
        <div className="relative h-[72px] w-24 flex-none overflow-hidden rounded-[12px]">
          <ListingImage src={s.listing.coverPhotoUrl} alt="" sizes="96px" tint={tintFor(s.listing.id)} label="" />
        </div>
        <div>
          <h1 className="m-0 font-display text-[30px] leading-tight font-bold tracking-[-0.02em]">
            {s.role === 'guest' ? `How was ${s.listing.title}?` : `How was ${other} as a guest?`}
          </h1>
          <p className="m-0 mt-1 text-ink-2">
            {s.role === 'guest' ? `Hosted by ${other}` : s.listing.title} · {formatStay(s.checkIn, s.checkOut)}
          </p>
        </div>
      </div>

      {s.status !== 'closed' && (
        <div className="flex gap-3 rounded-[14px] bg-canvas px-[18px] py-4">
          <Eye aria-hidden className="mt-0.5 size-5 flex-none text-ink-2" />
          <p className="m-0 text-ink-2">
            Reviews are double-blind. {other} can’t see yours until they’ve reviewed you too, or until {lastDay}, whichever comes
            first. Neither of you can edit after that.
          </p>
        </div>
      )}

      {s.status === 'not_open' && (
        <Banner tone="info" title="Reviews open after check-out">
          You can write one from {formatDay(s.checkOut)} until {lastDay}.
        </Banner>
      )}

      {s.status === 'open' && (!submitted || editing) && (
        <ReviewForm state={s} onSubmitted={() => setEditing(false)} backHref={backHref} />
      )}

      {s.status === 'open' && submitted && !editing && (
        <div role="status" className="flex flex-col gap-2.5 rounded-panel border border-brand-line bg-brand-soft p-5 text-brand-ink">
          <p className="m-0 text-[17px] font-semibold">Thanks, your review is saved.</p>
          <p className="m-0">
            It goes live when {other} reviews you, or on {lastDay}. You gave {s.mine!.rating} out of 5 overall.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline-dark" onClick={() => setEditing(true)}>
              Edit review
            </Button>
            <Button asChild variant="dark">
              <Link href={backHref}>{backLabel}</Link>
            </Button>
          </div>
        </div>
      )}

      {s.status === 'closed' && <Published state={s} />}
    </div>
  );
}

type Draft = { rating?: number; categories: ReviewCategories; publicText: string; privateNote: string };

function ReviewForm({ state: s, onSubmitted, backHref }: { state: ReviewStateDto; onSubmitted: () => void; backHref: string }) {
  const router = useRouter();
  const [d, setD] = useState<Draft>(() => ({
    rating: s.mine?.rating ?? undefined,
    categories: s.mine?.categories ?? {},
    publicText: s.mine?.publicText ?? '',
    privateNote: s.mine?.privateNote ?? '',
  }));
  const [tried, setTried] = useState(false);
  const save = useSaveReview(s.bookingId);
  const submit = useSubmitReview(s.bookingId);
  const other = s.other.firstName;
  const categories = reviewCategoriesFor(s.role);
  const missing = [!d.rating && 'overall', ...categories.filter((c) => !d.categories[c])].filter(Boolean);
  const textMissing = !d.publicText.trim();
  const error = submit.error ?? save.error;

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (missing.length || textMissing) return;
        submit.mutate(
          { rating: d.rating!, categories: d.categories, publicText: d.publicText, privateNote: d.privateNote || undefined },
          {
            onSuccess: (next) => {
              onSubmitted();
              if (next.theirs) toast.success('Both reviews are live now.');
            },
          },
        );
      }}
    >
      <StarInput label="Overall" large value={d.rating} onChange={(rating) => setD({ ...d, rating })} invalid={tried && !d.rating} />
      {categories.map((c) => (
        <StarInput
          key={c}
          label={REVIEW_CATEGORY_LABELS[c]}
          value={d.categories[c]}
          onChange={(n) => setD({ ...d, categories: { ...d.categories, [c]: n } })}
          invalid={tried && !d.categories[c]}
        />
      ))}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="review-public" className="font-semibold">
          Public review
        </Label>
        <span id="review-public-hint" className="text-sm text-muted">
          {s.role === 'guest' ? 'Shown on the listing with your first name.' : `${other} sees it once reviews are published.`}
        </span>
        <Textarea
          id="review-public"
          rows={5}
          maxLength={1000}
          value={d.publicText}
          onChange={(e) => setD({ ...d, publicText: e.target.value })}
          placeholder={s.role === 'guest' ? 'What should the next guest know?' : `How was hosting ${other}?`}
          aria-describedby="review-public-hint"
          aria-invalid={tried && textMissing}
        />
        {tried && textMissing && <span className="text-sm font-medium text-danger-ink">Write a few words for the next person</span>}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="review-private" className="font-semibold">
          Private note to {other} (optional)
        </Label>
        <span id="review-private-hint" className="text-sm text-muted">
          Only {other} sees this{s.role === 'guest' ? '. Good for small fixes.' : '.'}
        </span>
        <Textarea
          id="review-private"
          rows={3}
          maxLength={1000}
          value={d.privateNote}
          onChange={(e) => setD({ ...d, privateNote: e.target.value })}
          aria-describedby="review-private-hint"
        />
      </div>

      {tried && (missing.length > 0 || textMissing) && (
        <p role="alert" className="m-0 text-sm font-medium text-danger-ink">
          Rate every part and write a public review to submit.
        </p>
      )}
      {error && (
        <p role="alert" className="m-0 text-sm font-medium text-danger-ink">
          {errorMessage(error)}
        </p>
      )}
      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" size="xl" loading={submit.isPending}>
          Submit review
        </Button>
        {!s.mine?.submittedAt && (
          <Button
            variant="ghost"
            size="xl"
            loading={save.isPending}
            onClick={() =>
              save.mutate(
                { rating: d.rating, categories: d.categories, publicText: d.publicText, privateNote: d.privateNote },
                {
                  onSuccess: (next) => {
                    toast.success(`Saved. You can finish it until ${formatDay(next.lastDay)}.`);
                    router.push(backHref);
                  },
                },
              )
            }
          >
            Save for later
          </Button>
        )}
      </div>
    </form>
  );
}

function Published({ state: s }: { state: ReviewStateDto }) {
  const other = s.other.firstName;
  return (
    <div className="flex flex-col gap-5">
      {!s.mine?.publishedAt && (
        <Banner tone="info" title="Reviews for this stay are closed">
          The window closed on {formatDay(s.lastDay)}{s.mine ? ' before your review was submitted.' : '.'}
        </Banner>
      )}
      {s.mine?.publishedAt && <ReviewCard title="Your review" review={s.mine} privateLabel={`Your private note to ${other}`} />}
      {s.theirs ? (
        <ReviewCard title={`${other}’s review of you`} review={s.theirs} privateLabel="Private note to you" />
      ) : (
        <p className="m-0 text-muted">{other} didn’t leave a review.</p>
      )}
    </div>
  );
}

function ReviewCard({ title, review, privateLabel }: { title: string; review: ReviewContentDto; privateLabel: string }) {
  return (
    <section className="flex flex-col gap-2 rounded-panel border border-line p-5">
      <h2 className="m-0 text-lg font-semibold">{title}</h2>
      {review.rating && <StarRow value={review.rating} />}
      <p className="m-0 whitespace-pre-line">{review.publicText}</p>
      {review.privateNote && (
        <p className="m-0 rounded-field bg-canvas px-3 py-2 text-sm text-ink-2">
          <span className="font-semibold">{privateLabel}:</span> {review.privateNote}
        </p>
      )}
    </section>
  );
}
