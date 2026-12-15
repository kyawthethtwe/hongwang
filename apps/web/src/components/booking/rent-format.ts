import { cardLabel, todayInBangkok, type RentPaymentDto, type RentScheduleDto } from '@hongwang/shared';
import { formatDay, formatShortDay } from '@/lib/format';
import type { badgeVariants } from '@/components/ui/feedback';
import type { VariantProps } from 'class-variance-authority';

type Tone = NonNullable<VariantProps<typeof badgeVariants>['tone']>;

export const rentPeriod = (m: Pick<RentPaymentDto, 'start' | 'end'>) => `${formatShortDay(m.start)} – ${formatShortDay(m.end)}`;

export const bangkokDay = (iso: string) => formatDay(todayInBangkok(new Date(iso)));

/** The status pill for a rent month, as both sides see it. */
export function rentBadge(m: RentPaymentDto): { tone: Tone; label: string } {
  switch (m.status) {
    case 'paid':
      return { tone: 'brand', label: 'Paid' };
    case 'late':
      return { tone: 'danger', label: 'Late' };
    case 'terminated':
      return { tone: 'danger', label: 'Stay ended' };
    case 'void':
      return { tone: 'neutral', label: 'Not needed' };
    default:
      return { tone: 'info', label: 'Due' };
  }
}

/** One line under the period: how it was paid, or what happens next. */
export function rentDetail(m: RentPaymentDto, s: Pick<RentScheduleDto, 'autopay' | 'card'>, viewer: 'guest' | 'host'): string {
  switch (m.status) {
    case 'paid':
      if (m.seq === 1) return 'Paid at checkout';
      return `Paid ${m.paidAt ? bangkokDay(m.paidAt) : ''}${m.autopaid ? ' by autopay' : ''}${m.method === 'promptpay' ? ' with PromptPay' : m.last4 ? `, card ending ${m.last4}` : ''}`;
    case 'late':
      return `${m.declined ? 'Card declined. ' : ''}Pay by ${formatDay(m.payBy)}, or the stay ends ${formatDay(m.endsOn)}`;
    case 'terminated':
      return m.termination ? `${m.termination.daysStayed} days stayed, taken from the deposit` : 'Not paid';
    case 'void':
      return 'The stay ended before this month';
    default:
      if (viewer === 'host') return `Due ${formatDay(m.dueOn)}`;
      return s.autopay && s.card ? `Charged to your ${cardLabel(s.card)} on ${formatDay(m.dueOn)}` : `Due ${formatDay(m.dueOn)}, pay from the link`;
  }
}
