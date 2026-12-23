'use client';

import type { AdminReportDto } from '@hongwang/shared';
import { format, parseISO } from 'date-fns';
import { useQueryState } from 'nuqs';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label, Textarea } from '@/components/ui/field';
import { Banner, EmptyState, Skeleton } from '@/components/ui/feedback';
import { apiFetch, errorMessage } from '@/lib/api/client';
import { useAdminAction, useReport, useReports } from '@/lib/queries/admin';
import { cn } from '@/lib/utils';

const when = (iso: string) => format(parseISO(iso), 'EEE, MMM d, HH:mm');

/** Owner: Admin module. Reported conversations, with the original text. */
export function ReportsView() {
  const reports = useReports();
  const [selected, setSelected] = useQueryState('id');
  const items = reports.data ?? [];
  const id = selected ?? items[0]?.threadId ?? null;

  return (
    <>
      <h1 className="m-0 font-display text-[30px] font-medium tracking-[-0.01em]">Reports</h1>
      <p className="-mt-2.5 mb-0 text-muted">Conversations people reported. You see what was written, including hidden contact details.</p>
      {reports.isLoading ? (
        <Skeleton className="h-40" />
      ) : reports.isError ? (
        <Banner tone="danger">{errorMessage(reports.error)}</Banner>
      ) : items.length === 0 ? (
        <EmptyState title="No reports">Reported conversations show up here.</EmptyState>
      ) : (
        <div className="flex flex-wrap items-start gap-5">
          <ul aria-label="Reports" className="m-0 flex w-full list-none flex-col gap-2 p-0 lg:w-[300px] lg:flex-none">
            {items.map((r) => (
              <li key={r.threadId}>
                <button
                  type="button"
                  aria-current={r.threadId === id ? 'true' : undefined}
                  onClick={() => void setSelected(r.threadId)}
                  className={cn(
                    'flex w-full flex-col gap-1 rounded-card border-2 bg-surface p-3.5 text-left',
                    r.threadId === id ? 'border-ink' : 'border-line hover:border-line-strong',
                  )}
                >
                  <span className="font-semibold">{r.listing.title}</span>
                  <span className="text-sm text-ink-2">
                    {r.reportedBy.name} reported · {when(r.reportedAt)}
                  </span>
                  <span
                    className={cn(
                      'self-start rounded-small px-2 py-0.5 text-xs font-semibold',
                      r.resolvedAt ? 'bg-brand-soft text-brand-ink' : 'bg-warn-bg text-warn-ink',
                    )}
                  >
                    {r.resolvedAt ? 'Resolved' : 'Open'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {id && <ReportDetail key={id} id={id} />}
        </div>
      )}
    </>
  );
}

function ReportDetail({ id }: { id: string }) {
  const report = useReport(id);
  const [note, setNote] = useState('');
  const resolve = useAdminAction((text: string) => apiFetch<AdminReportDto>(`/admin/reports/${id}/resolve`, { method: 'POST', body: { note: text } }));
  const r = report.data;
  if (report.isLoading) return <Skeleton className="h-96 min-w-0 flex-[999_1_420px]" />;
  if (!r) return <Banner tone="danger">{errorMessage(report.error)}</Banner>;
  const name = (side: 'guest' | 'host') => (side === 'guest' ? r.guest.name : r.host.name);

  return (
    <section aria-label="Report detail" className="flex min-w-0 flex-[999_1_420px] flex-col gap-4 rounded-sheet border border-line bg-surface p-[22px]">
      <div>
        <h2 className="m-0 font-display text-xl font-medium">{r.listing.title}</h2>
        <p className="m-0 mt-0.5 text-ink-2">
          {r.guest.name} (guest) and {r.host.name} (host)
        </p>
      </div>
      <div className="rounded-button bg-warn-bg px-4 py-3 text-warn-ink">
        <p className="m-0 text-[13px] font-semibold">
          {r.reportedBy.name} reported this on {when(r.reportedAt)}
        </p>
        <p className="m-0">“{r.reason}”</p>
      </div>
      <ol aria-label="Messages" className="m-0 flex list-none flex-col gap-2 p-0">
        {r.messages.map((m) => (
          <li key={m.id} className="rounded-button bg-canvas px-3 py-2.5">
            <span className="block text-[13px] text-muted">
              {name(m.sender)} · {when(m.createdAt)}
              {m.hadContact && <span className="font-medium text-warn-ink"> · contact details were hidden from the other side</span>}
            </span>
            <span className="whitespace-pre-wrap">{m.body}</span>
          </li>
        ))}
      </ol>
      {r.resolvedAt ? (
        <p role="status" className="m-0 rounded-field bg-brand-soft px-3.5 py-3 font-medium text-brand-ink">
          Resolved by {r.resolvedBy?.name ?? 'an admin'} on {when(r.resolvedAt)}: {r.resolution}
        </p>
      ) : (
        <form
          className="flex flex-col gap-2 border-t border-line pt-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            resolve.mutate(note.trim());
          }}
        >
          <Label htmlFor="resolve-note">What did you do?</Label>
          <Textarea id="resolve-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: warned the host about payments outside Hongwang" />
          {resolve.isError && (
            <p role="alert" className="m-0 text-sm text-danger-ink">
              {errorMessage(resolve.error)}
            </p>
          )}
          <Button type="submit" size="lg" className="self-start" disabled={!note.trim()} loading={resolve.isPending}>
            Mark resolved
          </Button>
        </form>
      )}
    </section>
  );
}
