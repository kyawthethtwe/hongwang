'use client';

import { IDENTITY_CONTENT_TYPES } from '@hongwang/shared';
import { ImagePlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/api/client';

type Photo = { id: string; preview: string; progress: number; key?: string; error?: string };
type Upload = (file: File, onProgress: (percent: number) => void) => Promise<string>;

/** Evidence photos that upload as soon as they're picked: a problem report, or damage taken off a deposit. */
export function usePhotoUploads(upload: Upload, max: number) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  // Free the preview URLs when photos go away.
  const previews = useRef(new Set<string>());
  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const update = (id: string, patch: Partial<Photo>) => setPhotos((all) => all.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  function add(files: FileList | null) {
    const room = max - photos.length;
    if (files && files.length > room) toast.error(`You can add up to ${max} photos.`);
    for (const file of Array.from(files ?? []).slice(0, Math.max(0, room))) {
      const id = crypto.randomUUID();
      const preview = URL.createObjectURL(file);
      previews.current.add(preview);
      if (!(IDENTITY_CONTENT_TYPES as readonly string[]).includes(file.type)) {
        setPhotos((all) => [...all, { id, preview, progress: 0, error: 'Use a JPG, PNG or WebP photo' }]);
        continue;
      }
      setPhotos((all) => [...all, { id, preview, progress: 0 }]);
      upload(file, (progress) => update(id, { progress }))
        .then((key) => update(id, { key, progress: 100 }))
        .catch((err: unknown) => update(id, { error: errorMessage(err) }));
    }
  }

  function remove(id: string) {
    const p = photos.find((x) => x.id === id);
    if (p) {
      URL.revokeObjectURL(p.preview);
      previews.current.delete(p.preview);
    }
    setPhotos((all) => all.filter((x) => x.id !== id));
  }

  return {
    photos,
    max,
    add,
    remove,
    reset: () => setPhotos([]),
    uploading: photos.some((p) => !p.key && !p.error),
    keys: photos.flatMap((p) => (p.key ? [p.key] : [])),
  };
}

export type PhotoUploads = ReturnType<typeof usePhotoUploads>;

export function PhotoPicker({ uploads, legend, hint, error }: { uploads: PhotoUploads; legend: string; hint: string; error?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const { photos, max } = uploads;
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-sm font-semibold">
        {legend} <span className="font-normal text-muted">({hint})</span>
      </legend>
      {photos.length > 0 && (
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
                onClick={() => uploads.remove(p.id)}
                aria-label={`Remove photo ${i + 1}`}
                className="absolute top-1 right-1 inline-flex size-8 items-center justify-center rounded-full border-0 bg-surface/90 text-ink"
              >
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {photos.length < max && (
        <>
          <input
            ref={input}
            type="file"
            accept={IDENTITY_CONTENT_TYPES.join(',')}
            multiple
            className="sr-only"
            aria-label={legend}
            tabIndex={-1}
            onChange={(e) => {
              uploads.add(e.target.files);
              e.target.value = '';
            }}
          />
          <Button type="button" variant="outline" className="self-start font-medium" onClick={() => input.current?.click()}>
            <ImagePlus aria-hidden className="size-4" />
            Add photos
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="m-0 text-[13px] font-medium text-danger-ink">
          {error}
        </p>
      )}
    </fieldset>
  );
}
