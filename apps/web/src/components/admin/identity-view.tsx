'use client';

import {
  HOST_ID_DOCUMENT_LABELS,
  IDENTITY_REJECT_REASON_LABELS,
  IDENTITY_REJECT_REASONS,
  type AdminIdentityDetailDto,
  type IdentityRejectReason,
  type IdentitySubmissionStatus,
} from '@hongwang/shared';
import { format, formatDistanceToNowStrict, parseISO } from 'date-fns';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label, Select, Textarea } from '@/components/ui/field';
import { Banner, EmptyState, Skeleton } from '@/components/ui/feedback';
import { apiFetch, errorMessage } from '@/lib/api/client';
import { useAdminAction, useIdentityCheck, useIdentityQueue } from '@/lib/queries/admin';
import { cn } from '@/lib/utils';
import { CheckList } from './admin-shell';

const STATUS: Record<IdentitySubmissionStatus, { label: string; className: string }> = {
  pending: { label: 'Waiting', className: 'bg-warn-bg text-warn-ink' },
  approved: { label: 'Approved', className: 'bg-brand-soft text-brand-ink' },
  rejected: { label: 'Rejected', className: 'bg-danger-bg text-danger-ink' },
};

/** Owner: Admin module. "Identity checks" (design D1): the queue, then one person's documents. */
export function IdentityChecksView() {
  const queue = useIdentityQueue();
  const [selected, setSelected] = useQueryState('id');
  const items = queue.data ?? [];
  const id = selected ?? items[0]?.id ?? null;

  return (
    <>
      <h1 className="m-0 font-display text-[30px] font-medium tracking-[-0.01em]">Identity checks</h1>
      {queue.isLoading ? (
        <Skeleton className="h-40" />
      ) : queue.isError ? (
        <Banner tone="danger">{errorMessage(queue.error)}</Banner>
      ) : items.length === 0 && !selected ? (
        <EmptyState title="Nothing to check">New hosts’ ID photos show up here.</EmptyState>
      ) : (
        <div className="flex flex-wrap items-start gap-5">
          <ul aria-label="Queue" className="m-0 flex w-full list-none flex-col gap-2 p-0 lg:w-[300px] lg:flex-none">
            {items.map((k) => (
              <li key={k.id}>
                <button
                  type="button"
                  aria-current={k.id === id ? 'true' : undefined}
                  onClick={() => void setSelected(k.id)}
                  className={cn(
                    'flex w-full flex-col gap-1 rounded-card border-2 bg-surface p-3.5 text-left',
                    k.id === id ? 'border-ink' : 'border-line hover:border-line-strong',
                  )}
                >
                  <span className="font-semibold">{k.user.name}</span>
                  <span className="text-sm text-ink-2">
                    {formatDistanceToNowStrict(parseISO(k.submittedAt), { addSuffix: true })} · {HOST_ID_DOCUMENT_LABELS[k.documentType]}
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    <span className={cn('rounded-small px-2 py-0.5 text-xs font-semibold', STATUS[k.status].className)}>{STATUS[k.status].label}</span>
                    {k.resubmitted && <span className="rounded-small bg-subtle px-2 py-0.5 text-xs font-semibold text-ink-2">Resubmitted</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {id && <IdentityDetail key={id} id={id} />}
        </div>
      )}
    </>
  );
}

function IdentityDetail({ id }: { id: string }) {
  const detail = useIdentityCheck(id);
  const d = detail.data;
  const [reason, setReason] = useState<IdentityRejectReason | ''>('');
  const [message, setMessage] = useState('');
  const approve = useAdminAction(() => apiFetch<AdminIdentityDetailDto>(`/admin/identity/${id}/approve`, { method: 'POST' }));
  const reject = useAdminAction((body: { reason: IdentityRejectReason; message?: string }) =>
    apiFetch<AdminIdentityDetailDto>(`/admin/identity/${id}/reject`, { method: 'POST', body }),
  );

  if (detail.isLoading) return <Skeleton className="h-96 min-w-0 flex-[999_1_420px]" />;
  if (!d) return <Banner tone="danger">{errorMessage(detail.error)}</Banner>;
  const error = approve.error ?? reject.error;
  const doc = d.documentType === 'passport' ? 'passport' : 'ID';

  return (
    <section aria-label="Identity check detail" className="flex min-w-0 flex-[999_1_420px] flex-col gap-4 rounded-sheet border border-line bg-surface p-[22px]">
      <div>
        <h2 className="m-0 font-display text-xl font-medium">{d.user.name}</h2>
        <p className="m-0 mt-0.5 text-ink-2">{d.account}</p>
      </div>
      {d.previous && (
        <p className="m-0 rounded-field bg-warn-bg px-3.5 py-2.5 text-sm text-warn-ink">
          Resubmitted: rejected on {format(parseISO(d.previous.reviewedAt), 'MMM d')} ({IDENTITY_REJECT_REASON_LABELS[d.previous.reason].toLowerCase()})
          {d.previous.message ? `, “${d.previous.message}”` : ''}
        </p>
      )}
      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 rounded-button bg-canvas px-4 py-3.5 text-sm">
        {[
          ['Document', HOST_ID_DOCUMENT_LABELS[d.documentType]],
          ['Name on the document', d.legalName],
          ['Number', `•••• ${d.documentLast4}`],
          ['Expires', format(parseISO(d.expiresOn), 'MMM d, yyyy')],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-[13px] font-semibold text-ink-2">{k}</dt>
            <dd className="m-0">{v}</dd>
          </div>
        ))}
      </dl>
      {d.files.length ? (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
          {d.files.map((f) => (
            <a key={f.kind} href={f.url} target="_blank" rel="noreferrer noopener" className="group flex flex-col gap-1.5 text-sm text-ink no-underline">
              {/* Private, short-lived links: no image optimizer. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={f.url} alt={f.label} referrerPolicy="no-referrer" className="aspect-[4/3] w-full rounded-field border border-line bg-canvas object-cover group-hover:border-line-strong" />
              {f.label}
            </a>
          ))}
        </div>
      ) : (
        <p className="m-0 text-muted">
          {d.filesDeletedAt ? `The photos were deleted on ${format(parseISO(d.filesDeletedAt), 'MMM d, yyyy')}.` : 'No photos.'}
        </p>
      )}
      <CheckList checks={d.checks} />

      {d.status === 'pending' ? (
        <>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3 border-t border-line pt-3.5">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reject-reason">If rejecting, why?</Label>
              <Select id="reject-reason" value={reason} onChange={(e) => setReason(e.target.value as IdentityRejectReason | '')}>
                <option value="">Choose a reason</option>
                {IDENTITY_REJECT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {IDENTITY_REJECT_REASON_LABELS[r]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reject-message">Message to host (optional)</Label>
              <Textarea id="reject-message" rows={2} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} />
            </div>
          </div>
          {reason === 'fraud' && <p className="m-0 text-sm text-ink-2">The host is only told we couldn’t verify the documents, and can’t resubmit. Your message stays in the audit log.</p>}
          {error && (
            <p role="alert" className="m-0 text-sm font-medium text-danger-ink">
              {errorMessage(error)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline-dark"
              size="lg"
              disabled={!reason}
              loading={reject.isPending}
              onClick={() => reason && reject.mutate({ reason, message: message.trim() || undefined })}
            >
              Reject and ask to retake
            </Button>
            <Button size="lg" loading={approve.isPending} onClick={() => approve.mutate(undefined)}>
              Approve identity
            </Button>
          </div>
          <p className="m-0 text-sm text-muted">Compare the selfie with the {doc} photo before you approve.</p>
        </>
      ) : (
        <p role="status" className={cn('m-0 rounded-field px-3.5 py-3 font-medium', d.status === 'approved' ? 'bg-brand-soft text-brand-ink' : 'bg-warn-bg text-warn-ink')}>
          {d.status === 'approved'
            ? `${d.user.name} is verified and can publish listings.`
            : d.rejectReason === 'fraud'
              ? `${d.user.name}’s ID was rejected for suspected fraud.`
              : `${d.user.name} was asked to retake the photos.`}
          {d.reviewedBy && d.reviewedAt && (
            <span className="block text-sm font-normal">
              {d.reviewedBy.name} · {format(parseISO(d.reviewedAt), 'MMM d, HH:mm')}
              {d.rejectReason ? ` · ${IDENTITY_REJECT_REASON_LABELS[d.rejectReason]}` : ''}
              {d.message ? ` · “${d.message}”` : ''}
            </span>
          )}
        </p>
      )}
    </section>
  );
}
