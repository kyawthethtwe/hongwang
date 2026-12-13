import { toBaht, type MonthlyTermsDto, type Satang } from '@hongwang/shared';
import { formatTHB, pluralize } from '@/lib/format';

/** "No deposit", "1 month's deposit", "2 months' deposit" */
export const depositLabel = (months: number) =>
  months === 0 ? 'No deposit' : months === 1 ? '1 month’s deposit' : `${months} months’ deposit`;

/** "Electricity ฿7/kWh · water ฿20/m³" */
export const ratesLabel = (m: Pick<MonthlyTermsDto, 'electricityRate' | 'waterRate'>) =>
  `Electricity ${formatTHB(m.electricityRate)}/kWh · water ${formatTHB(m.waterRate)}/m³`;

/** "3 months minimum" */
export const minimumLabel = (m: Pick<MonthlyTermsDto, 'minMonths'>) => `${pluralize(m.minMonths, 'month')} minimum`;

/** Map pin label: 1_800_000 -> "฿18k", 1_450_000 -> "฿14.5k". */
export function shortTHB(satang: Satang) {
  const baht = toBaht(satang);
  if (baht < 1000) return formatTHB(satang);
  const k = Math.round(baht / 100) / 10;
  return `฿${k.toLocaleString('en-US')}k`;
}
