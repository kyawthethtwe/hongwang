'use client';

import { BOOKING_STATUS_LABELS, type AdminUserDto } from '@hongwang/shared';
import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input, Label, Textarea } from '@/components/ui/field';
import { Badge, Banner, Skeleton } from '@/components/ui/feedback';
import { Dialog, DialogFooter } from '@/components/ui/overlays';
import { apiFetch, errorMessage } from '@/lib/api/client';
import { formatStay } from '@/lib/format';
import { useAdminAction, useAdminUser, useAdminUsers } from '@/lib/queries/admin';

const KYC = { verified: 'Verified', pending: 'Waiting for review', rejected: 'Rejected', none: 'Not needed' } as const;
const cell = 'border-b border-line px-3 py-3 align-middle';

/** Owner: Admin module. "Users" (design D1): search, suspend and reinstate, details. */
export function UsersView() {
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim());
  const users = useAdminUsers(query);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <>
      <h1 className="m-0 font-display text-[30px] font-bold tracking-[-0.02em]">Users</h1>
      <label className="flex max-w-[420px] flex-col gap-1.5 text-sm font-semibold">
        Search by name, email, phone or booking ref
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} className="font-normal" />
      </label>
      {users.isError ? (
        <Banner tone="danger">{errorMessage(users.error)}</Banner>
      ) : (
        <div className="overflow-x-auto rounded-sheet border border-line bg-surface px-5 py-1">
          <table className="w-full min-w-[760px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-ink-2">
                {['Name', 'Roles', 'Identity', 'Status'].map((h) => (
                  <th key={h} scope="col" className={`${cell} font-semibold first:pl-0`}>
                    {h}
                  </th>
                ))}
                <th scope="col" className={`${cell} pr-0 text-right font-semibold`}>
                  Action
                </th>
              </tr>
            </thead>
            <tbody>
              {users.isLoading ? (
                <tr>
                  <td colSpan={5} className="py-4">
                    <Skeleton className="h-24" />
                  </td>
                </tr>
              ) : users.data?.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-muted">
                    Nobody matches “{query}”.
                  </td>
                </tr>
              ) : (
                users.data?.map((u) => (
                  <tr key={u.id}>
                    <td className={`${cell} pl-0`}>
                      <button type="button" className="min-h-11 font-medium text-brand underline-offset-4 hover:underline" onClick={() => setOpen(u.id)}>
                        {u.name}
                      </button>
                      <span className="block text-xs text-muted">{u.email ?? u.phone}</span>
                    </td>
                    <td className={cell}>{u.roles.map((r) => r[0]!.toUpperCase() + r.slice(1)).join(', ')}</td>
                    <td className={cell}>{KYC[u.kycStatus]}</td>
                    <td className={cell}>
                      <Badge tone={u.status === 'active' ? 'brand' : 'danger'}>
                        {u.status === 'active' ? 'Active' : u.status === 'deleted' ? 'Deleted' : `Suspended${u.suspendedReason ? ` · ${u.suspendedReason}` : ''}`}
                      </Badge>
                    </td>
                    <td className={`${cell} pr-0 text-right`}>
                      <UserAction user={u} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
      <UserDetail id={open} onClose={() => setOpen(null)} />
    </>
  );
}

function UserAction({ user: u }: { user: AdminUserDto }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const suspend = useAdminAction((r: string) => apiFetch<AdminUserDto>(`/admin/users/${u.id}/suspend`, { method: 'POST', body: { reason: r } }));
  const reinstate = useAdminAction(() => apiFetch<AdminUserDto>(`/admin/users/${u.id}/unsuspend`, { method: 'POST' }));
  if (u.status === 'deleted' || u.roles.includes('admin')) return null;
  if (u.status === 'suspended') {
    return (
      <Button
        variant="outline-dark"
        size="sm"
        loading={reinstate.isPending}
        onClick={() =>
          reinstate.mutate(undefined, {
            onSuccess: () => toast.success(`${u.name} is reinstated. Their listings stay paused until they turn them on.`),
            onError: (err) => toast.error(errorMessage(err)),
          })
        }
      >
        Reinstate
      </Button>
    );
  }
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={`Suspend ${u.name}?`}
      description="They’re signed out everywhere at once, and their live listings are paused."
      trigger={
        <Button variant="danger-outline" size="sm">
          Suspend
        </Button>
      }
    >
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          suspend.mutate(reason.trim(), {
            onSuccess: () => {
              setOpen(false);
              toast.success(`${u.name} is suspended.`);
            },
          });
        }}
      >
        <Label htmlFor={`suspend-${u.id}`}>Reason (in the audit log)</Label>
        <Textarea id={`suspend-${u.id}`} rows={2} maxLength={300} required value={reason} onChange={(e) => setReason(e.target.value)} />
        {suspend.isError && (
          <p role="alert" className="m-0 text-sm text-danger-ink">
            {errorMessage(suspend.error)}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={!reason.trim()} loading={suspend.isPending}>
            Suspend
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

function UserDetail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const detail = useAdminUser(id);
  const d = detail.data;
  return (
    <Dialog open={!!id} onOpenChange={(o) => !o && onClose()} title={d?.name ?? 'User'} description={d ? `${d.email ?? d.phone ?? ''} · joined ${d.joinedAt.slice(0, 7)}` : undefined}>
      {!d ? (
        <Skeleton className="h-32" />
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          <section>
            <h3 className="m-0 mb-1.5 text-base font-semibold">Listings ({d.listings.length})</h3>
            {d.listings.length ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {d.listings.map((l) => (
                  <li key={l.id}>
                    {l.title} <span className="text-muted">· {l.status.replace('_', ' ')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-muted">None.</p>
            )}
          </section>
          <section>
            <h3 className="m-0 mb-1.5 text-base font-semibold">Bookings ({d.bookings.length})</h3>
            {d.bookings.length ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {d.bookings.map((b) => (
                  <li key={b.id}>
                    {b.ref} · {b.listingTitle} · {formatStay(b.checkIn, b.checkOut)}{' '}
                    <span className="text-muted">
                      · {b.role} · {BOOKING_STATUS_LABELS[b.status]}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-muted">None.</p>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}
