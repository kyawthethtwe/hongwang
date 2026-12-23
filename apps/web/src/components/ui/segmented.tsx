'use client';

import { cn } from '@/lib/utils';

/**
 * Two choices with a plate that slides to the chosen one (Nightly / Monthly, Sign in / Create account).
 *   <Segmented label="Length of stay" value={v} onChange={set} options={[['nightly', 'Nightly'], ['monthly', 'Monthly']]} />
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly [readonly [T, string], readonly [T, string]];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('relative inline-grid grid-cols-2 rounded-card bg-subtle p-1', className)}>
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-[7px] bg-surface shadow-pop transition-transform duration-300 ease-sign',
          value === options[1][0] && 'translate-x-full',
        )}
      />
      {options.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => value !== id && onChange(id)}
          className={cn(
            'relative min-h-11 cursor-pointer rounded-[7px] border-0 bg-transparent px-5 text-[15px] text-ink',
            value === id ? 'font-semibold' : 'font-medium',
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
