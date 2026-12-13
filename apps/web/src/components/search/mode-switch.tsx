'use client';

import type { StayType } from '@hongwang/shared';
import { cn } from '@/lib/utils';

/** Nightly / Monthly (design E1): two toggle buttons in a pill. */
export function ModeSwitch({ value, onChange, className }: { value: StayType; onChange: (v: StayType) => void; className?: string }) {
  return (
    <div
      role="group"
      aria-label="Length of stay"
      className={cn('inline-flex gap-1 rounded-full bg-subtle p-1', className)}
    >
      {(
        [
          ['nightly', 'Nightly'],
          ['monthly', 'Monthly'],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => value !== id && onChange(id)}
          className={cn(
            'min-h-11 cursor-pointer rounded-full border-0 px-5 text-[15px] text-ink',
            value === id
              ? 'bg-surface font-semibold shadow-pop'
              : 'bg-transparent font-medium hover:bg-line-soft',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
