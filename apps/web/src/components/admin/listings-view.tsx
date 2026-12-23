'use client';

import { PROPERTY_TYPE_LABELS, ROOM_TYPE_LABELS, formatTHB, type AdminListingDetailDto, type ContactFlagDto } from '@hongwang/shared';
import { diffWords } from 'diff';
import { format, formatDistanceToNowStrict, parseISO } from 'date-fns';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { ListingImage } from '@/components/listings/listing-image';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/field';
import { Banner, EmptyState, Skeleton } from '@/components/ui/feedback';
import { apiFetch, errorMessage } from '@/lib/api/client';
import { useAdminAction, useListingQueue, useListingReview } from '@/lib/queries/admin';
import { cn } from '@/lib/utils';
import { CheckList } from './admin-shell';

const KYC_LABEL = { verified: 'identity verified', pending: 'identity check waiting', rejected: 'identity rejected', none: 'identity not checked' } as const;

/** Owner: Admin module. "Listing reviews" (design D1): the queue, then one listing to decide on. */
export function ListingReviewsView() {
  const queue = useListingQueue();
  const [selected, setSelected] = useQueryState('id');
  const items = queue.data ?? [];
  const id = selected ?? items[0]?.id ?? null;

  return (
    <>
      <h1 className="m-0 font-display text-[30px] font-medium tracking-[-0.01em]">Listing reviews</h1>
      {queue.isLoading ? (
        <Skeleton className="h-40" />
      ) : queue.isError ? (
        <Banner tone="danger">{errorMessage(queue.error)}</Banner>
      ) : items.length === 0 && !selected ? (
        <EmptyState title="Nothing to review">New and resubmitted listings show up here.</EmptyState>
      ) : (
        <div className="flex flex-wrap items-start gap-5">
          <ul aria-label="Queue" className="m-0 flex w-full list-none flex-col gap-2 p-0 lg:w-[300px] lg:flex-none">
            {items.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  aria-current={l.id === id ? 'true' : undefined}
                  onClick={() => void setSelected(l.id)}
                  className={cn(
                    'flex w-full flex-col gap-1 rounded-card border-2 bg-surface p-3.5 text-left',
                    l.id === id ? 'border-ink' : 'border-line hover:border-line-strong',
                  )}
                >
                  <span className="font-semibold">{l.title}</span>
                  <span className="text-sm text-ink-2">
                    {l.host.name} · {l.submittedAt ? formatDistanceToNowStrict(parseISO(l.submittedAt), { addSuffix: true }) : 'not submitted'}
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    <span className="rounded-small bg-warn-bg px-2 py-0.5 text-xs font-semibold text-warn-ink">{l.resubmitted ? 'Resubmitted' : 'Waiting'}</span>
                    {l.contactFlags > 0 && (
                      <span className="rounded-small bg-danger-bg px-2 py-0.5 text-xs font-semibold text-danger-ink">Contact details</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {id && <ListingDetail key={id} id={id} />}
        </div>
      )}
    </>
  );
}

/** The text with each contact-detail range marked. */
function Flagged({ text, flags }: { text: string; flags: ContactFlagDto[] }) {
  if (!flags.length) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const f of [...flags].sort((a, b) => a.start - b.start)) {
    parts.push(text.slice(at, f.start));
    parts.push(
      <mark key={f.start} className="rounded-small bg-warn-bg px-0.5 text-ink">
        {text.slice(f.start, f.end)}
      </mark>,
    );
    at = f.end;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

function Changes({ before, after }: { before: string; after: string }) {
  const parts = diffWords(before, after);
  if (!parts.some((p) => p.added || p.removed)) return <p className="m-0 text-muted">No changes to the description.</p>;
  return (
    <p className="m-0">
      {parts.map((p, i) =>
        p.added ? (
          <ins key={i} className="bg-brand-soft text-brand-ink no-underline">
            {p.value}
          </ins>
        ) : p.removed ? (
          <del key={i} className="bg-danger-bg text-danger-ink">
            {p.value}
          </del>
        ) : (
          <span key={i}>{p.value}</span>
        ),
      )}
    </p>
  );
}

function suggestion(d: AdminListingDetailDto): string {
  const fields = [...new Set(d.contactFlags.map((f) => (f.field === 'houseRules' ? 'house rules' : f.field)))];
  return fields.length
    ? `Please remove the contact details from your ${fields.join(' and ')}. Guests can message you on Hongwang, and you can share contact details there once a booking is confirmed.`
    : '';
}

function ListingDetail({ id }: { id: string }) {
  const detail = useListingReview(id);
  const d = detail.data;
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState<'published' | 'changes' | null>(null);
  const publish = useAdminAction(() => apiFetch<AdminListingDetailDto>(`/admin/listings/${id}/publish`, { method: 'POST' }));
  const changes = useAdminAction((text: string) =>
    apiFetch<AdminListingDetailDto>(`/admin/listings/${id}/request-changes`, { method: 'POST', body: { message: text } }),
  );

  if (detail.isLoading) return <Skeleton className="h-96 min-w-0 flex-[999_1_420px]" />;
  if (!d) return <Banner tone="danger">{errorMessage(detail.error)}</Banner>;
  const note = message ?? suggestion(d);
  const pending = d.status === 'in_review' && !done;
  const error = publish.error ?? changes.error;

  return (
    <section aria-label="Listing review detail" className="flex min-w-0 flex-[999_1_420px] flex-col gap-4 rounded-sheet border border-line bg-surface p-[22px]">
      <div>
        <h2 className="m-0 font-display text-xl font-medium">{d.title}</h2>
        <p className="m-0 mt-0.5 text-ink-2">
          {d.host.name} ({KYC_LABEL[d.host.kycStatus]}) · {ROOM_TYPE_LABELS[d.roomType]} · {PROPERTY_TYPE_LABELS[d.propertyType]} · {formatTHB(d.basePrice)}{' '}
          a night · {d.area} · {d.photos.length} photos
        </p>
      </div>
      {d.photos.length > 0 && (
        <div className="grid grid-cols-5 gap-1.5">
          {d.photos.slice(0, 5).map((p) => (
            <div key={p.url} className="relative h-[70px] overflow-hidden rounded-small">
              <ListingImage src={p.url} alt={p.caption ?? ''} sizes="140px" />
            </div>
          ))}
        </div>
      )}
      {d.previous && pending && (
        <div className="rounded-button border border-line px-4 py-3.5">
          <p className="m-0 mb-1 text-[13px] font-semibold text-ink-2">Description changes since your last review ({format(parseISO(d.previous.reviewedAt), 'EEE, MMM d')})</p>
          <Changes before={d.previous.description} after={d.description} />
          {d.reviewNote && <p className="m-0 mt-2 text-sm text-ink-2">You asked: “{d.reviewNote}”</p>}
        </div>
      )}
      <div className="rounded-button bg-canvas px-4 py-3.5">
        <p className="m-0 mb-1 text-[13px] font-semibold text-ink-2">Description</p>
        <p className="m-0 whitespace-pre-line">
          <Flagged text={d.description} flags={d.contactFlags.filter((f) => f.field === 'description')} />
        </p>
        {d.houseRulesNote && (
          <>
            <p className="m-0 mt-3 mb-1 text-[13px] font-semibold text-ink-2">House rules</p>
            <p className="m-0 whitespace-pre-line">
              <Flagged text={d.houseRulesNote} flags={d.contactFlags.filter((f) => f.field === 'houseRules')} />
            </p>
          </>
        )}
      </div>
      <CheckList checks={d.checks} />

      {pending ? (
        <>
          <div className="flex flex-col gap-1.5 border-t border-line pt-3.5">
            <Label htmlFor="changes-message">Message if requesting changes</Label>
            <Textarea id="changes-message" rows={2} value={note} onChange={(e) => setMessage(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="m-0 text-sm font-medium text-danger-ink">
              {errorMessage(error)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline-dark"
              size="lg"
              disabled={!note.trim()}
              loading={changes.isPending}
              onClick={() => changes.mutate(note.trim(), { onSuccess: () => setDone('changes') })}
            >
              Request changes
            </Button>
            <Button size="lg" disabled={!!d.blockedReason} loading={publish.isPending} onClick={() => publish.mutate(undefined, { onSuccess: () => setDone('published') })}>
              Publish
            </Button>
            {d.blockedReason && <span className="text-sm font-medium text-warn-ink">{d.blockedReason}</span>}
          </div>
        </>
      ) : (
        <p
          role="status"
          className={cn(
            'm-0 rounded-field px-3.5 py-3 font-medium',
            done === 'changes' || d.status === 'rejected' ? 'bg-warn-bg text-warn-ink' : 'bg-brand-soft text-brand-ink',
          )}
        >
          {done === 'changes' || d.status === 'rejected'
            ? `Changes requested. ${d.host.name} has been told what to fix.`
            : d.status === 'published'
              ? `${d.title} is live.`
              : 'This listing isn’t waiting for review.'}
        </p>
      )}
    </section>
  );
}
