import { cn } from '@/lib/utils';

export interface SignText {
  th: string;
  en: string;
}

export const FREE: SignText = { th: 'ว่าง', en: 'Free' };
export const BOOKED: SignText = { th: 'เต็ม', en: 'Booked' };

const SIZES = {
  tag: {
    box: 'h-14 w-[104px]',
    face: 'rounded-[7px] after:inset-1 after:rounded-[4px] after:border-[1.5px]',
    th: 'text-[21px] leading-none',
    en: 'mt-0.5 text-[11px]',
  },
  card: {
    box: 'h-[104px] w-44',
    face: 'rounded-button after:inset-1.5 after:rounded-small after:border-2',
    th: 'text-[40px]',
    en: 'text-sm',
  },
  hero: {
    box: 'h-[116px] w-full sm:h-[270px]',
    face: 'rounded-panel after:inset-1.5 after:rounded-field after:border-2 sm:rounded-[18px] sm:after:inset-[11px] sm:after:rounded-card sm:after:border-[3px]',
    th: 'text-[44px] sm:text-[clamp(64px,8vw,104px)]',
    en: 'text-sm sm:text-2xl',
  },
} as const;

/**
 * The enamel "ห้องว่าง" sign. Blue side out means free; `turned` flips it to the white "booked" side.
 *   <Sign />  <Sign turned />  <Sign size="hero" hung front={{ th: 'ห้องว่าง', en: '17 rooms free tonight' }} />
 */
export function Sign({
  turned = false,
  size = 'tag',
  hung = false,
  front = FREE,
  back = BOOKED,
  className,
}: {
  turned?: boolean;
  size?: keyof typeof SIZES;
  /** Draws the nail and strings above it (hero and card sizes). */
  hung?: boolean;
  front?: SignText;
  back?: SignText;
  className?: string;
}) {
  const s = SIZES[size];
  return (
    <span className={cn('block perspective-[1200px]', s.box, hung && (size === 'hero' ? 'mt-[50px] sm:mt-[92px]' : 'mt-[92px]'), className)}>
      <span className={cn('relative block size-full transition-transform duration-700 ease-sign transform-3d', turned && 'rotate-y-180')}>
        {hung && (
          <svg
            aria-hidden
            viewBox="0 0 470 100"
            preserveAspectRatio="xMidYMax slice"
            className={cn('absolute left-0 w-full text-ink', size === 'hero' ? '-top-[50px] h-[55px] sm:-top-[92px] sm:h-[100px]' : '-top-[92px] h-[100px]')}
          >
            <path d="M235 4 90 98M235 4 380 98" stroke="currentColor" strokeWidth="4" fill="none" />
            <circle cx="235" cy="7" r="7" fill="currentColor" />
          </svg>
        )}
        <Face text={front} size={size} hidden={turned} className="bg-brand text-white after:border-white" thClassName="text-sign" />
        <Face text={back} size={size} hidden={!turned} className="rotate-y-180 bg-surface text-brand after:border-brand" />
      </span>
    </span>
  );
}

function Face({
  text,
  size,
  hidden,
  className,
  thClassName,
}: {
  text: SignText;
  size: keyof typeof SIZES;
  hidden: boolean;
  className: string;
  thClassName?: string;
}) {
  const s = SIZES[size];
  return (
    <span
      aria-hidden={hidden || undefined}
      className={cn('absolute inset-0 grid place-content-center text-center font-display backface-hidden after:absolute', s.face, className)}
    >
      <span lang="th" className={cn('block leading-[1.15] font-medium', s.th, thClassName)}>
        {text.th}
      </span>
      <span className={cn('block leading-tight', s.en)}>{text.en}</span>
    </span>
  );
}
