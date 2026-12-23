'use client';

import type { ListingPhotoDto } from '@hongwang/shared';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import Image from 'next/image';
import Lightbox, { isImageSlide, type Slide } from 'yet-another-react-lightbox';
import Captions from 'yet-another-react-lightbox/plugins/captions';
import Counter from 'yet-another-react-lightbox/plugins/counter';
import 'yet-another-react-lightbox/styles.css';
import 'yet-another-react-lightbox/plugins/captions.css';
import 'yet-another-react-lightbox/plugins/counter.css';

const plate = 'size-11 rounded-button bg-surface p-2.5 text-ink';

/** Full-screen photos: swipe, arrow keys or the buttons. Loaded only when someone opens it. */
export default function PhotoViewer({
  photos,
  title,
  index,
  onClose,
}: {
  photos: ListingPhotoDto[];
  title: string;
  /** The photo to start on; null when closed. */
  index: number | null;
  onClose: () => void;
}) {
  const slides: Slide[] = photos.map((p, i) => ({
    src: p.url,
    alt: p.caption || `${title}, photo ${i + 1}`,
    description: p.caption ?? undefined,
  }));
  return (
    <Lightbox
      open={index !== null}
      index={index ?? 0}
      close={onClose}
      slides={slides}
      plugins={[Captions, Counter]}
      captions={{ descriptionTextAlign: 'center' }}
      carousel={{ finite: photos.length < 2, preload: 1 }}
      controller={{ closeOnBackdropClick: true, closeOnPullDown: true }}
      labels={{ Lightbox: `Photos of ${title}` }}
      styles={{ container: { backgroundColor: 'var(--color-ink)' } }}
      render={{
        iconPrev: () => <ChevronLeft className={plate} />,
        iconNext: () => <ChevronRight className={plate} />,
        iconClose: () => <X className={plate} />,
        slide: ({ slide }) =>
          isImageSlide(slide) ? (
            <div className="relative size-full">
              <Image src={slide.src} alt={slide.alt ?? ''} fill sizes="100vw" className="object-contain" draggable={false} />
            </div>
          ) : undefined,
        ...(photos.length < 2 && { buttonPrev: () => null, buttonNext: () => null }),
      }}
    />
  );
}
