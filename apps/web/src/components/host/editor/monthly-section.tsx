'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  HIGH_ELECTRICITY_RATE,
  HOST_FEE_RATE,
  MAX_ELECTRICITY_RATE,
  MAX_WATER_RATE,
  MIN_MONTHLY_PRICE,
  MONTHLY_DEPOSIT_MONTHS,
  monthlyHostFee,
  toBaht,
  toSatang,
  type MonthlyDepositMonths,
} from '@hongwang/shared';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { formatTHB } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Checkbox, Field, Input, RadioCard, Select } from '@/components/ui/field';
import { msg, SectionFooter, toNumber, useSectionSave, type SectionProps } from './shared';

const MONTH_OPTIONS = [1, 2, 3, 6, 9, 12] as const;
const monthsLabel = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

// Baht in the form, satang to the API. Rent is only required while monthly stays are on.
const schema = z
  .object({
    monthlyEnabled: z.boolean(),
    monthlyPrice: z.number().int('Whole baht only').max(1_000_000).or(z.nan()),
    minMonths: z.number().int(),
    maxMonths: z.number().int(),
    monthlyDepositMonths: z.number().int(),
    electricityRate: z.number({ error: 'Enter the rate' }).min(0).max(toBaht(MAX_ELECTRICITY_RATE), `At most ฿${toBaht(MAX_ELECTRICITY_RATE)}`),
    waterRate: z.number({ error: 'Enter the rate' }).min(0).max(toBaht(MAX_WATER_RATE), `At most ฿${toBaht(MAX_WATER_RATE)}`),
  })
  .superRefine((v, ctx) => {
    if (v.monthlyEnabled && !(v.monthlyPrice >= toBaht(MIN_MONTHLY_PRICE))) {
      ctx.addIssue({ code: 'custom', path: ['monthlyPrice'], message: `At least ${formatTHB(MIN_MONTHLY_PRICE)} a month` });
    }
    if (v.maxMonths < v.minMonths) {
      ctx.addIssue({ code: 'custom', path: ['maxMonths'], message: 'Must be at least the shortest stay' });
    }
  });

/** Monthly stays (design E4): rent, length, deposit, and the electricity and water rates guests pay the host. */
export function MonthlySection(props: SectionProps) {
  const { listing } = props;
  const m = listing.monthlySettings;
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      monthlyEnabled: listing.monthlyEnabled,
      monthlyPrice: m.price ? toBaht(m.price) : Number.NaN,
      minMonths: m.minMonths,
      maxMonths: m.maxMonths,
      monthlyDepositMonths: m.depositMonths,
      electricityRate: toBaht(m.electricityRate),
      waterRate: toBaht(m.waterRate),
    },
  });
  const { register, handleSubmit, watch, setValue, formState } = form;
  const { errors } = formState;
  const { save, saving } = useSectionSave(listing, form, props);

  const on = watch('monthlyEnabled');
  const rentBaht = watch('monthlyPrice');
  const rent = Number.isFinite(rentBaht) && rentBaht > 0 ? toSatang(rentBaht) : 0;
  const minMonths = watch('minMonths');
  const deposit = watch('monthlyDepositMonths');
  const elec = watch('electricityRate');
  const highElec = Number.isFinite(elec) && toSatang(elec) > HIGH_ELECTRICITY_RATE;
  const fee = HOST_FEE_RATE * 100;

  const depositSub = (n: MonthlyDepositMonths) =>
    n === 0 ? 'Easier to book' : `${rent ? formatTHB(rent * n) : ''}${n === 2 ? `${rent ? ' · ' : ''}the Bangkok norm` : ''}`;

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={handleSubmit(async (v) => {
        const dto = await save({
          monthlyEnabled: v.monthlyEnabled,
          ...(Number.isFinite(v.monthlyPrice) && v.monthlyPrice > 0 ? { monthlyPrice: toSatang(v.monthlyPrice) } : {}),
          minMonths: v.minMonths,
          maxMonths: v.maxMonths,
          monthlyDepositMonths: v.monthlyDepositMonths as MonthlyDepositMonths,
          electricityRate: toSatang(v.electricityRate),
          waterRate: toSatang(v.waterRate),
        });
        if (dto) props.onNext();
      })}
    >
      <p className="m-0 -mt-2 text-ink-2">
        Rent the place by the month, the way Bangkok leases work: rent and a deposit, with electricity and water paid to you.
      </p>

      <label
        className={cn(
          'flex cursor-pointer items-start gap-3 rounded-card border-2 bg-surface px-4 py-3.5',
          on ? 'border-brand' : 'border-line-card',
        )}
      >
        <Checkbox className="mt-0.5 size-[22px]" {...register('monthlyEnabled')} />
        <span className="flex flex-col gap-0.5">
          <span className="font-semibold">Offer monthly stays</span>
          <span className="text-sm text-muted">
            Guests find the place under Monthly in search. Nightly and monthly guests share one calendar, so they never overlap.
          </span>
        </span>
      </label>

      {on && (
        <>
          <fieldset className="m-0 flex flex-col gap-3.5 border-0 p-0">
            <legend className="mb-2 p-0 font-display text-lg font-medium">Rent and length</legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3.5">
              <Field label="Rent per month (฿)" error={msg(errors.monthlyPrice)}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    inputMode="numeric"
                    min={toBaht(MIN_MONTHLY_PRICE)}
                    placeholder="e.g. 18000"
                    className="min-h-[52px] text-lg font-semibold"
                    {...register('monthlyPrice', { setValueAs: toNumber })}
                  />
                )}
              </Field>
              <Field label="Shortest stay">
                {(p) => (
                  <Select
                    {...p}
                    className="min-h-[52px]"
                    {...register('minMonths', {
                      valueAsNumber: true,
                      onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                        const min = Number(e.target.value);
                        if (form.getValues('maxMonths') < min) setValue('maxMonths', min, { shouldDirty: true });
                      },
                    })}
                  >
                    {MONTH_OPTIONS.map((n) => (
                      <option key={n} value={n}>
                        {monthsLabel(n)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Longest stay" error={msg(errors.maxMonths)}>
                {(p) => (
                  <Select {...p} className="min-h-[52px]" {...register('maxMonths', { valueAsNumber: true })}>
                    {MONTH_OPTIONS.filter((n) => n >= minMonths).map((n) => (
                      <option key={n} value={n}>
                        {monthsLabel(n)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <div className="flex flex-col gap-1.5 rounded-card bg-canvas px-[18px] py-4" aria-live="polite">
              <p className="m-0 font-semibold">
                {rent
                  ? `Guests see ${formatTHB(rent)} a month. You get ${formatTHB(rent - monthlyHostFee(rent))} a month after the ${fee}% host fee. Electricity and water are paid to you directly.`
                  : 'Enter the monthly rent to see what you get.'}
              </p>
              <p className="m-0 text-sm text-muted">
                Hongwang keeps {fee}% of the rent and nothing on electricity, water or the deposit. Guests pay no service fee on monthly
                stays.
              </p>
            </div>
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
            <legend className="mb-2 p-0 font-display text-lg font-medium">Deposit</legend>
            <div className="flex flex-wrap gap-3">
              {MONTHLY_DEPOSIT_MONTHS.map((n) => (
                <RadioCard
                  key={n}
                  className="flex-[1_1_160px]"
                  name="monthlyDepositMonths"
                  value={n}
                  checked={deposit === n}
                  onChange={() => setValue('monthlyDepositMonths', n, { shouldDirty: true })}
                  title={n === 0 ? 'No deposit' : monthsLabel(n)}
                  sub={depositSub(n) || undefined}
                />
              ))}
            </div>
            <p className="m-0 text-sm text-muted">
              Guests pay it with the first month. Hongwang holds it and returns it within 7 days of move-out, less any damage you show
              with photos. If a month’s rent goes unpaid, the days stayed come off it.
            </p>
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
            <legend className="mb-2 p-0 font-display text-lg font-medium">Electricity and water</legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3.5">
              <Field label="Electricity, ฿ per kWh" error={msg(errors.electricityRate)}>
                {(p) => (
                  <Input
                    {...p}
                    aria-describedby={[p['aria-describedby'], 'elec-hint'].filter(Boolean).join(' ')}
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min={0}
                    className="min-h-[52px]"
                    {...register('electricityRate', { setValueAs: toNumber })}
                  />
                )}
              </Field>
              <Field label="Water, ฿ per m³" error={msg(errors.waterRate)}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    inputMode="decimal"
                    step="1"
                    min={0}
                    className="min-h-[52px]"
                    {...register('waterRate', { setValueAs: toNumber })}
                  />
                )}
              </Field>
            </div>
            <p id="elec-hint" className={cn('m-0 text-sm', highElec ? 'font-medium text-warn-ink' : 'text-muted')} aria-live="polite">
              {highElec
                ? 'That is above what most Bangkok buildings charge (฿6–9 per kWh). Guests see it before they book.'
                : 'The government rate is about ฿4 per kWh and ฿18 per m³; most Bangkok buildings charge ฿6–9 per kWh. Guests see your rates before they book.'}
            </p>
            <p className="m-0 text-sm text-muted">
              Guests see these rates before they book and pay electricity and water to you directly; Hongwang charges only the rent.
              A booking keeps the rates it was made with, so a change here only applies to new bookings.
            </p>
          </fieldset>

          <div className="rounded-card border border-line bg-canvas px-[18px] py-4">
            <p className="m-0 font-semibold">Requests and leaving early</p>
            <p className="m-0 mt-1 text-ink-2">
              Monthly stays are always requests: you have 24 hours to accept, and the guest pays the first month and the deposit when
              you do. Guests can leave early with 30 days’ notice; rent for the days after they leave goes back to them.
            </p>
          </div>
        </>
      )}

      <SectionFooter onBack={props.onBack} saving={saving} />
    </form>
  );
}
