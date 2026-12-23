'use client';

import { AUDIT_ACTION_LABELS } from '@hongwang/shared';
import { format, isToday, isYesterday, parseISO } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Banner, Skeleton } from '@/components/ui/feedback';
import { errorMessage } from '@/lib/api/client';
import { useAuditLog } from '@/lib/queries/admin';

const cell = 'border-b border-line px-3 py-3 align-top';
const when = (iso: string) => {
  const d = parseISO(iso);
  return isToday(d) ? `Today, ${format(d, 'HH:mm')}` : isYesterday(d) ? `Yesterday, ${format(d, 'HH:mm')}` : format(d, 'EEE, MMM d, HH:mm');
};

/** Owner: Admin module. "Audit log" (design D1): every admin action, newest first. */
export function AuditView() {
  const log = useAuditLog();
  const items = log.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <h1 className="m-0 font-display text-[30px] font-medium tracking-[-0.01em]">Audit log</h1>
      <p className="-mt-2.5 mb-0 text-muted">Every admin action, newest first. Entries can’t be edited or deleted.</p>
      {log.isError ? (
        <Banner tone="danger">{errorMessage(log.error)}</Banner>
      ) : (
        <div className="relative overflow-x-auto rounded-sheet border border-line bg-surface px-5 py-1">
          <table className="w-full min-w-[720px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-ink-2">
                {['When', 'Admin', 'Action', 'Target', 'Note'].map((h) => (
                  <th key={h} scope="col" className={`${cell} font-semibold first:pl-0 last:pr-0`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {log.isLoading ? (
                <tr>
                  <td colSpan={5} className="py-4">
                    <Skeleton className="h-24" />
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-muted">
                    No admin actions yet.
                  </td>
                </tr>
              ) : (
                items.map((a) => (
                  <tr key={a.id}>
                    <td className={`${cell} pl-0 whitespace-nowrap`}>{when(a.createdAt)}</td>
                    <td className={cell}>{a.admin.name}</td>
                    <td className={cell}>{AUDIT_ACTION_LABELS[a.action]}</td>
                    <td className={cell}>{a.targetLabel}</td>
                    <td className={`${cell} pr-0 text-ink-2`}>{a.note}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
      {log.hasNextPage && (
        <Button variant="outline" className="self-start" loading={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
          Show older entries
        </Button>
      )}
    </>
  );
}
