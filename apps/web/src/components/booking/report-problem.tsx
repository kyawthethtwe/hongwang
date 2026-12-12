'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  DISPUTE_REASON_LABELS,
  DISPUTE_REASONS,
  IDENTITY_CONTENT_TYPES,
  MAX_DISPUTE_PHOTOS,
  openDisputeInputSchema,
  type BookingDto,
  type OpenDisputeInput,
} from '@hongwang/shared';
import { ImagePlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { Field, Select, Textarea } from '@/components/ui/field';
import { Dialog, DialogFooter } from '@/components/ui/overlays';
import { Card } from '@/components/ui/surfaces';
import { errorMessage } from '@/lib/api/client';
import { applyFieldErrors, formErrorMap } from '@/lib/auth/form';
import { formatTHB } from '@/lib/format';
import { uploadDisputePhoto, useOpenDispute } from '@/lib/queries/disputes';
import { formatMoment, paidWith } from './booking-format';

type Photo = { id: string; file: File; preview: string; progress: number; key?: string; error?: string };

/** Owner: Disputes module. "Report a problem" on the trip page (design B2), or what happened to the report. */
export function ReportProblem({ booking: b, now }: { booking: BookingDto; now: number }) {
  const [open, setOpen] = useState(false);
  const host = b.host.firstName;

  if (b.dispute) {
    const d = b.dispute;
    const decided = d.status === 'decided';
    return (
      <Card className="flex flex-col gap-3 bg-canvas" aria-labelledby="report-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="report-title" className="m-0 text-base font-semibold">
            {d.source === 'chargeback' ? 'Your bank disputed this payment' : 'You reported a problem'}
          </h2>
          <Badge tone={decided ? 'brand' : 'warn'}>{decided ? 'Decided' : 'We’re looking into it'}</Badge>
        </div>
        {d.source === 'guest' && (
          <p className="m-0 text-ink-2">
            {d.ref} · {d.reason ? DISPUTE_REASON_LABELS[d.reason] : 'Problem'} · {formatMoment(d.openedAt)}
          </p>
        )}
        {!decided ? (
          <p className="m-0 text-ink-2">
            {host}’s payout is on hold while our team reads your report and your messages. We’ll email you the decision, usually within 3 days.
          </p>
        ) : (
          <p role="status" className="m-0 rounded-[10px] bg-brand-soft px-3.5 py-3 font-medium text-brand-ink">
            {d.refundAmount
              ? `${formatTHB(d.refundAmount)} is on its way back to ${paidWith(b.payment, true)} and should arrive within 5–10 business days.`
              : 'We looked into it and no refund is due for this stay.'}
          </p>
        )}
        {decided && d.note && <blockquote className="m-0 border-l-2 border-line pl-3 text-ink-2">{d.note}</blockquote>}
      </Card>
    );
  }

  const w = b.reportWindow;
  if (!w) return null;
  const early = now < Date.parse(w.opensAt);
  return (
    <Card className="flex flex-col gap-3 bg-canvas">
      <h2 className="m-0 text-base font-semibold">Something wrong when you arrive?</h2>
      <p className="m-0 text-ink-2">
        Report a problem within 24 hours of check-in and {host}’s payout stays on hold while we look into it.{' '}
        {early ? 'You can report from your check-in day.' : `Open until ${formatMoment(w.closesAt)}.`}
      </p>
      <Button variant="outline" className="self-start" disabled={early} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Report a problem
      </Button>
      <ReportProblemDialog booking={b} open={open} onOpenChange={setOpen} />
    </Card>
  );
}

function ReportProblemDialog({ booking: b, open, onOpenChange }: { booking: BookingDto; open: boolean; onOpenChange: (o: boolean) => void }) {
  const report = useOpenDispute(b.id);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<OpenDisputeInput>({
    resolver: zodResolver(openDisputeInputSchema, formErrorMap),
    defaultValues: { reason: '' as OpenDisputeInput['reason'], description: '', photoKeys: [] },
  });

  // Free the preview URLs when photos go away.
  const previews = useRef(new Set<string>());
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const uploading = photos.some((p) => !p.key && !p.error);

  function update(id: string, patch: Partial<Photo>) {
    setPhotos((all) => all.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  function addFiles(files: FileList | null) {
    const room = MAX_DISPUTE_PHOTOS - photos.length;
    const picked = Array.from(files ?? []).slice(0, Math.max(0, room));
    if (files && files.length > room) toast.error(`You can add up to ${MAX_DISPUTE_PHOTOS} photos.`);
    for (const file of picked) {
      const id = crypto.randomUUID();
      const preview = URL.createObjectURL(file);
      previews.current.add(preview);
      if (!(IDENTITY_CONTENT_TYPES as readonly string[]).includes(file.type)) {
        setPhotos((all) => [...all, { id, file, preview, progress: 0, error: 'Use a JPG, PNG or WebP photo' }]);
        continue;
      }
      setPhotos((all) => [...all, { id, file, preview, progress: 0 }]);
      uploadDisputePhoto(b.id, file, (progress) => update(id, { progress }))
        .then((key) => update(id, { key, progress: 100 }))
        .catch((err: unknown) => update(id, { error: errorMessage(err) }));
    }
    if (fileInput.current) fileInput.current.value = '';
  }

  function remove(id: string) {
    setPhotos((all) => {
      const p = all.find((x) => x.id === id);
      if (p) {
        URL.revokeObjectURL(p.preview);
        previews.current.delete(p.preview);
      }
      return all.filter((x) => x.id !== id);
    });
  }

  const onSubmit = handleSubmit(async (values) => {
    try {
      await report.mutateAsync({ ...values, photoKeys: photos.flatMap((p) => (p.key ? [p.key] : [])) });
      onOpenChange(false);
      toast.success('Problem reported. We’ll email you the decision.');
    } catch (err) {
      if (!applyFieldErrors(err, setError, ['reason', 'description'])) toast.error(errorMessage(err));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          report.reset();
          reset();
          setPhotos([]);
        }
        onOpenChange(o);
      }}
      title="Report a problem"
      description={`${b.host.firstName}’s payout stays on hold until our team decides. Tell us what happened and add photos if you can.`}
      className="max-w-xl"
    >
      <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4" noValidate>
        <Field label="What went wrong?" error={errors.reason?.message}>
          {(p) => (
            <Select {...p} {...register('reason')}>
              <option value="" disabled>
                Choose one
              </option>
              {DISPUTE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {DISPUTE_REASON_LABELS[r]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="What happened?" hint="When it started, what you tried, and what the host said." error={errors.description?.message}>
          {(p) => <Textarea rows={5} {...p} {...register('description')} />}
        </Field>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 font-semibold">
            Photos <span className="font-normal text-muted">(optional, up to {MAX_DISPUTE_PHOTOS})</span>
          </legend>
          <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-4">
            {photos.map((p, i) => (
              <li key={p.id} className="relative overflow-hidden rounded-[10px] border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview */}
                <img src={p.preview} alt={`Photo ${i + 1}`} className="block h-24 w-full object-cover" />
                <span className="block px-2 py-1 text-xs text-ink-2" role={p.error ? 'alert' : undefined}>
                  {p.error ?? (p.key ? 'Added' : `Uploading ${p.progress}%`)}
                </span>
                <button
                  type="button"
                  onClick={() => remove(p.id)}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute top-1 right-1 inline-flex size-8 items-center justify-center rounded-full border-0 bg-surface/90 text-ink"
                >
                  <X aria-hidden className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          {photos.length < MAX_DISPUTE_PHOTOS && (
            <>
              <input
                ref={fileInput}
                type="file"
                accept={IDENTITY_CONTENT_TYPES.join(',')}
                multiple
                className="sr-only"
                id="dispute-photos"
                onChange={(e) => addFiles(e.target.files)}
              />
              <Button type="button" variant="outline" className="self-start font-medium" onClick={() => fileInput.current?.click()}>
                <ImagePlus aria-hidden className="size-4" />
                Add photos
              </Button>
            </>
          )}
        </fieldset>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button type="submit" loading={report.isPending} disabled={uploading}>
            {uploading ? 'Uploading photos…' : 'Send report'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
