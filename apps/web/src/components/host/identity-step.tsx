'use client';

import {
  HOST_ID_DOCUMENT_LABELS,
  HOST_ID_DOCUMENTS,
  IDENTITY_CONTENT_TYPES,
  IDENTITY_FILES,
  MAX_IDENTITY_FILE_BYTES,
  addDays,
  submitIdentityInputSchema,
  todayInBangkok,
  type HostIdDocument,
  type IdentityFileKind,
  type SubmitIdentityInput,
} from '@hongwang/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Banner, Skeleton } from '@/components/ui/feedback';
import { Field, Input, RadioCard } from '@/components/ui/field';
import { errorMessage } from '@/lib/api/client';
import { applyFieldErrors, formErrorMap } from '@/lib/auth/form';
import { uploadIdentityPhoto, useIdentityStatus, useSubmitIdentity } from '@/lib/queries/identity';
import { cn } from '@/lib/utils';

type Slot =
  | { state: 'uploading'; name: string; preview: string; progress: number }
  | { state: 'done'; name: string; preview: string }
  | { state: 'error'; message: string };

const KEY_FIELD = { front: 'frontKey', back: 'backKey', selfie: 'selfieKey' } as const;
const FIELDS = ['legalName', 'documentNumber', 'expiresOn', 'frontKey', 'backKey', 'selfieKey'] as const;

/** Onboarding step 2 (design C1): document type, photos to private storage, name, number and expiry. */
export function IdentityStep({ name, onNext }: { name: string; onNext: () => void }) {
  const status = useIdentityStatus();
  const s = status.data;
  if (status.isLoading) return <Skeleton className="h-80" />;
  if (!s) return <Banner tone="danger">{errorMessage(status.error)}</Banner>;

  const intro = (
    <div>
      <h2 className="m-0 font-display text-[22px] font-medium">Verify your identity</h2>
      <p className="m-0 mt-1 text-ink-2">Guests book with more confidence when hosts are verified. This takes about 3 minutes.</p>
    </div>
  );
  if (!s.canSubmit) {
    const done = s.kycStatus === 'verified';
    return (
      <div className="flex flex-col gap-5">
        {intro}
        <Banner tone={done ? 'success' : s.latest?.status === 'pending' ? 'info' : 'danger'}>
          {done
            ? 'Your ID is verified.'
            : s.latest?.status === 'pending'
              ? 'We’re checking the photos you sent. Most checks finish within 1 business day.'
              : s.latest?.rejectReason}
        </Banner>
        <Button size="lg" className="self-start px-[22px]" onClick={onNext}>
          Continue
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      {intro}
      {s.latest?.status === 'rejected' && (
        <Banner tone="warn" title="Please retake your photos.">
          {s.latest.rejectReason}
          {s.latest.message && <span className="mt-1 block">“{s.latest.message}”</span>}
        </Banner>
      )}
      <IdentityForm name={name} onNext={onNext} />
    </div>
  );
}

function IdentityForm({ name, onNext }: { name: string; onNext: () => void }) {
  const submit = useSubmitIdentity();
  const [slots, setSlots] = useState<Partial<Record<IdentityFileKind, Slot>>>({});
  const latest = useRef<Partial<Record<IdentityFileKind, number>>>({});
  const previews = useRef(new Set<string>());
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    watch,
    formState: { errors, isSubmitted },
  } = useForm<SubmitIdentityInput>({
    resolver: zodResolver(submitIdentityInputSchema, formErrorMap),
    defaultValues: { documentType: 'national_id', legalName: '', documentNumber: '', expiresOn: '', frontKey: '', backKey: '', selfieKey: '' },
  });
  const doc = watch('documentType');

  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  function chooseDocument(d: HostIdDocument) {
    setValue('documentType', d);
    for (const k of Object.values(KEY_FIELD)) setValue(k, '');
    setSlots({});
  }

  async function pick(kind: IdentityFileKind, file: File) {
    const field = KEY_FIELD[kind];
    if (!(IDENTITY_CONTENT_TYPES as readonly string[]).includes(file.type)) {
      setSlots((p) => ({ ...p, [kind]: { state: 'error', message: 'Use a JPG, PNG or WebP photo' } }));
      return;
    }
    if (file.size > MAX_IDENTITY_FILE_BYTES) {
      setSlots((p) => ({ ...p, [kind]: { state: 'error', message: 'Photos can be up to 10 MB' } }));
      return;
    }
    const run = (latest.current[kind] ?? 0) + 1;
    latest.current[kind] = run;
    const preview = URL.createObjectURL(file);
    previews.current.add(preview);
    setValue(field, '');
    setSlots((p) => ({ ...p, [kind]: { state: 'uploading', name: file.name, preview, progress: 0 } }));
    try {
      const key = await uploadIdentityPhoto(kind, file, (progress) => {
        if (latest.current[kind] === run) setSlots((p) => ({ ...p, [kind]: { state: 'uploading', name: file.name, preview, progress } }));
      });
      if (latest.current[kind] !== run) return;
      setValue(field, key, { shouldValidate: isSubmitted });
      setSlots((p) => ({ ...p, [kind]: { state: 'done', name: file.name, preview } }));
    } catch (err) {
      if (latest.current[kind] === run) setSlots((p) => ({ ...p, [kind]: { state: 'error', message: errorMessage(err) } }));
    }
  }

  const uploading = Object.values(slots).some((x) => x.state === 'uploading');
  const onSubmit = handleSubmit(async (values) => {
    try {
      await submit.mutateAsync(values);
      onNext();
    } catch (err) {
      if (!applyFieldErrors(err, setError, FIELDS)) toast.error(errorMessage(err));
    }
  });
  const isId = doc === 'national_id';

  return (
    <form className="flex flex-col gap-5" onSubmit={onSubmit} noValidate>
      <fieldset className="m-0 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5 border-0 p-0">
        <legend className="mb-2 p-0 font-semibold">Document</legend>
        {HOST_ID_DOCUMENTS.map((d) => (
          <RadioCard key={d} name="document" value={d} checked={doc === d} onChange={() => chooseDocument(d)} title={HOST_ID_DOCUMENT_LABELS[d]} />
        ))}
      </fieldset>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        {IDENTITY_FILES[doc].map((f) => (
          <PhotoSlot key={`${doc}-${f.kind}`} label={f.label} hint={f.hint} slot={slots[f.kind]} error={errors[KEY_FIELD[f.kind]]?.message} onPick={(file) => void pick(f.kind, file)} />
        ))}
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        <Field label="Full name, as on the document" error={errors.legalName?.message} className="col-span-full">
          {(p) => <Input autoComplete="name" {...p} {...register('legalName')} />}
        </Field>
        <Field
          label={isId ? 'ID card number' : 'Passport number'}
          hint={isId ? '13 digits, on the front of the card' : undefined}
          error={errors.documentNumber?.message}
        >
          {(p) => <Input autoComplete="off" inputMode={isId ? 'numeric' : 'text'} spellCheck={false} {...p} {...register('documentNumber')} />}
        </Field>
        <Field label="Expiry date" error={errors.expiresOn?.message}>
          {(p) => <Input type="date" min={addDays(todayInBangkok(), 1)} {...p} {...register('expiresOn')} />}
        </Field>
      </div>

      <ul className="m-0 flex flex-col gap-1 pl-[18px] text-sm text-ink-2">
        <li>All four corners in the frame, no glare on the photo</li>
        <li>The name must match your account: {name}</li>
        <li>Only our trust team sees these files. We delete them 90 days after we’ve checked them.</li>
      </ul>
      <Button type="submit" size="lg" className="self-start px-[22px]" disabled={uploading} loading={submit.isPending}>
        Submit for review
      </Button>
    </form>
  );
}

function PhotoSlot({ label, hint, slot, error, onPick }: { label: string; hint: string; slot?: Slot; error?: string; onPick: (file: File) => void }) {
  const preview = slot && slot.state !== 'error' ? slot.preview : null;
  const problem = slot?.state === 'error' ? slot.message : error;
  return (
    <div className="flex flex-col gap-1.5">
      <label
        className={cn(
          'relative flex min-h-[150px] cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-card border-2 border-dashed p-4 text-center focus-within:outline-2 focus-within:outline-brand',
          slot?.state === 'done' ? 'border-brand bg-brand-soft' : problem ? 'border-danger-line bg-danger-bg' : 'border-line-strong bg-canvas',
        )}
      >
        {preview && (
          // A local preview of the file the host picked (object URL), not a served image.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="absolute inset-0 size-full object-cover opacity-25" />
        )}
        {slot?.state === 'done' ? <Check aria-hidden className="relative size-6 text-brand" /> : <Upload aria-hidden className="relative size-6 text-muted" />}
        <span className="relative font-semibold">{label}</span>
        <span className="relative text-[13px] text-ink-2">
          {slot?.state === 'done' ? 'Uploaded · tap to replace' : slot?.state === 'uploading' ? `Uploading… ${slot.progress}%` : hint}
        </span>
        {slot?.state === 'uploading' && (
          <span
            role="progressbar"
            aria-label={`Uploading ${label}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={slot.progress}
            className="relative h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-line"
          >
            <span className="block h-full rounded-full bg-brand transition-[width]" style={{ width: `${slot.progress}%` }} />
          </span>
        )}
        <input
          type="file"
          accept={IDENTITY_CONTENT_TYPES.join(',')}
          aria-invalid={problem ? true : undefined}
          className="absolute size-px opacity-0"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onPick(file);
          }}
        />
      </label>
      {problem && (
        <p role="alert" className="m-0 text-sm text-danger-ink">
          {problem}
        </p>
      )}
    </div>
  );
}
