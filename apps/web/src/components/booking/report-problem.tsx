'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  DISPUTE_REASON_LABELS,
  DISPUTE_REASONS,
  MAX_DISPUTE_PHOTOS,
  openDisputeInputSchema,
  type BookingDto,
  type OpenDisputeInput,
} from '@hongwang/shared';
import { useState } from 'react';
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
import { PhotoPicker, usePhotoUploads } from './photo-picker';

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
  const uploads = usePhotoUploads((file, onProgress) => uploadDisputePhoto(b.id, file, onProgress), MAX_DISPUTE_PHOTOS);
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

  const onSubmit = handleSubmit(async (values) => {
    try {
      await report.mutateAsync({ ...values, photoKeys: uploads.keys });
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
          uploads.reset();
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

        <PhotoPicker uploads={uploads} legend="Photos" hint={`optional, up to ${MAX_DISPUTE_PHOTOS}`} />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button type="submit" loading={report.isPending} disabled={uploads.uploading}>
            {uploads.uploading ? 'Uploading photos…' : 'Send report'}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
