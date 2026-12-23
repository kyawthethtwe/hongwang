'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { Sign, type SignText } from './sign';

/** The home page's hung sign: it swings once on load, and pressing it turns it over. */
export function HeroSign({ front, back }: { front: SignText; back?: SignText }) {
  const [turned, setTurned] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={turned}
      onClick={() => setTurned((t) => !t)}
      className="block w-full origin-top animate-sign-swing cursor-pointer rounded-[18px] border-0 bg-transparent p-0"
    >
      <span className="sr-only">Turn the sign over. </span>
      <Sign size="hero" hung turned={turned} front={front} back={back} />
    </button>
  );
}

/** Shows the free side, then turns to booked a moment after it comes into view. */
export function TurnsToBooked({ size = 'card', className }: { size?: 'tag' | 'card'; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [turned, setTurned] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        seen.disconnect();
        timer = setTimeout(() => setTurned(true), 700);
      },
      { threshold: 0.6 },
    );
    if (ref.current) seen.observe(ref.current);
    return () => {
      seen.disconnect();
      clearTimeout(timer);
    };
  }, []);
  return (
    <span ref={ref} className="block shrink-0">
      <Sign size={size} turned={turned} className={cn(className)} />
    </span>
  );
}
