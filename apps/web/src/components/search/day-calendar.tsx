'use client';

import type { IsoDate } from '@hongwang/shared';
import { format } from 'date-fns';
import { DayPicker, type Matcher } from 'react-day-picker';
import { CALENDAR_CLASSES, CALENDAR_COMPONENTS, fromIso, toIso } from './range-calendar';

/** One-day calendar for a monthly move-in (design E1/E2), styled like RangeCalendar. */
export function DayCalendar({
  value,
  onChange,
  unavailable,
  minDate,
  maxDate,
  numberOfMonths = 1,
}: {
  value: IsoDate | null;
  onChange: (day: IsoDate) => void;
  unavailable?: ReadonlySet<IsoDate>;
  minDate: IsoDate;
  maxDate?: IsoDate;
  numberOfMonths?: number;
}) {
  const disabled: Matcher[] = [{ before: fromIso(minDate) }];
  if (maxDate) disabled.push({ after: fromIso(maxDate) });
  if (unavailable?.size) disabled.push((d) => unavailable.has(toIso(d)));
  return (
    <DayPicker
      mode="single"
      numberOfMonths={numberOfMonths}
      selected={value ? fromIso(value) : undefined}
      defaultMonth={value ? fromIso(value) : fromIso(minDate)}
      startMonth={fromIso(minDate)}
      endMonth={maxDate ? fromIso(maxDate) : undefined}
      weekStartsOn={0}
      disabled={disabled}
      required
      onSelect={(d) => d && onChange(toIso(d))}
      modifiersClassNames={{
        selected: '[&>button]:bg-brand [&>button]:font-semibold [&>button]:text-white [&>button]:hover:bg-brand-hover',
      }}
      labels={{
        labelDayButton: (date, m) => [format(date, 'EEEE, MMMM d, yyyy'), m.selected ? 'move-in day' : null].filter(Boolean).join(', '),
      }}
      classNames={CALENDAR_CLASSES}
      components={CALENDAR_COMPONENTS}
    />
  );
}
