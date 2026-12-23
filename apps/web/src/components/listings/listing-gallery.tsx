'use client';

import type { ListingPhotoDto } from '@hongwang/shared';
import dynamic from 'next/dynamic';
import { useState, ViewTransition } from 'react';
import { cn } from '@/lib/utils';
import { ListingImage, tintFor } from './listing-image';

const PhotoViewer = dynamic(() => import('./photo-viewer'), { ssr: false });

/**
 * Photo grid (design A2): one large photo and four small ones, tinted placeholders where photos
 * are missing. Any photo, or "Show all N photos", opens the full-screen viewer.
 */
export function ListingGallery({
  listingId,
  title,
  photos,
}: {
  listingId: string;
  title: string;
  photos: ListingPhotoDto[];
}) {
  const [index, setIndex] = useState<number | null>(null);
  // Stays mounted after the first open, so closing can animate.
  const [opened, setOpened] = useState(false);
  const show = (i: number) => {
    setOpened(true);
    setIndex(i);
  };
  const [main, ...rest] = photos;
  const small = Array.from({ length: 4 }, (_, i) => rest[i] ?? null);
  const alt = (p: ListingPhotoDto | null | undefined, i: number) =>
    p?.caption || `${title}, photo ${i + 1}`;

  const tile = (
    p: ListingPhotoDto | null,
    i: number,
    className: string,
    sizes: string,
    priority = false,
  ) => {
    const body = (
      <ListingImage
        src={p?.url}
        alt={alt(p, i)}
        sizes={sizes}
        tint={tintFor(listingId, i)}
        priority={priority}
        label="Photo coming soon"
      />
    );
    return p ? (
      <button
        type="button"
        onClick={() => show(i)}
        aria-label={`Open photos: ${alt(p, i)}`}
        className={cn('relative block cursor-pointer overflow-hidden border-0 p-0', className)}
      >
        {body}
      </button>
    ) : (
      <div className={cn('relative overflow-hidden', className)}>{body}</div>
    );
  };

  return (
    <section aria-label="Photos" className="relative flex flex-wrap gap-2">
      <ViewTransition name={`room-photo-${listingId}`} share="room-photo" default="none">
        {tile(
          main ?? null,
          0,
          'h-64 flex-[2_1_480px] rounded-panel sm:h-[408px]',
          '(min-width: 1024px) 760px, 100vw',
          true,
        )}
      </ViewTransition>
      <div className="hidden flex-[1_1_320px] grid-cols-2 gap-2 sm:grid">
        {small.map((p, i) => (
          <div key={p?.id ?? `empty-${i}`}>
            {tile(p, i + 1, 'h-[200px] w-full rounded-card', '(min-width: 1024px) 220px, 50vw')}
          </div>
        ))}
      </div>
      {photos.length > 0 && (
        <button
          type="button"
          onClick={() => show(0)}
          className="absolute right-3 bottom-3 min-h-10 cursor-pointer rounded-field border border-ink bg-surface px-3.5 text-[13px] font-semibold text-ink"
        >
          Show all {photos.length} photo{photos.length === 1 ? '' : 's'}
        </button>
      )}
      {opened && (
        <PhotoViewer photos={photos} title={title} index={index} onClose={() => setIndex(null)} />
      )}
    </section>
  );
}
