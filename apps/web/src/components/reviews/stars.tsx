'use client';

import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';

/** One row of 1–5 star buttons (design B4): 44px targets, aria-pressed on the chosen one. */
export function StarInput({
  label,
  value,
  onChange,
  large,
  invalid,
}: {
  label: string;
  value: number | undefined;
  onChange: (n: number) => void;
  large?: boolean;
  invalid?: boolean;
}) {
  return (
    <fieldset className="m-0 flex flex-wrap items-center justify-between gap-3 border-0 border-b border-line p-0 pb-4">
      <legend className={cn('float-left p-0', large ? 'font-display text-xl font-medium' : 'font-medium')}>
        {label}
        {invalid && <span className="ml-2 text-sm font-medium text-danger-ink"> Pick 1 to 5 stars</span>}
      </legend>
      <span className="flex gap-0.5">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = !!value && n <= value;
          return (
            <button
              key={n}
              type="button"
              aria-label={`Rate ${label.toLowerCase()} ${n} out of 5`}
              aria-pressed={value === n}
              onClick={() => onChange(n)}
              className="flex size-11 items-center justify-center rounded-small hover:bg-subtle"
            >
              <Star aria-hidden className={cn(large ? 'size-[30px]' : 'size-6', on ? 'fill-star text-star-line' : 'text-muted')} strokeWidth={1.6} />
            </button>
          );
        })}
      </span>
    </fieldset>
  );
}

/** Read-only stars, e.g. on a published review. */
export function StarRow({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden className={cn('size-4', n <= value ? 'fill-star text-star-line' : 'text-line-strong')} strokeWidth={1.6} />
      ))}
    </span>
  );
}
