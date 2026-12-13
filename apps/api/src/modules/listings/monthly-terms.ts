import type { MonthlyTermsDto } from '@hongwang/shared';
import type { listings } from '../../database/schema';

type MonthlyColumns = Pick<
  typeof listings.$inferSelect,
  'monthlyEnabled' | 'monthlyPrice' | 'monthlyDepositMonths' | 'minMonths' | 'maxMonths' | 'electricityRate' | 'waterRate'
>;

/** The stored monthly terms, whether or not monthly stays are on. */
export function monthlySettingsOf(l: Omit<MonthlyColumns, 'monthlyEnabled'>): MonthlyTermsDto {
  return {
    price: Number(l.monthlyPrice),
    depositMonths: Number(l.monthlyDepositMonths) as MonthlyTermsDto['depositMonths'],
    minMonths: Number(l.minMonths),
    maxMonths: Number(l.maxMonths),
    electricityRate: Number(l.electricityRate),
    waterRate: Number(l.waterRate),
  };
}

/** What guests see: the terms when monthly stays are on, else null. */
export const monthlyTermsOf = (l: MonthlyColumns): MonthlyTermsDto | null => (l.monthlyEnabled ? monthlySettingsOf(l) : null);
