import { describe, expect, it } from 'vitest';
import { depositLabel, minimumLabel, ratesLabel, shortTHB } from './monthly-format';

describe('monthly labels', () => {
  it('names the deposit', () => {
    expect([0, 1, 2].map(depositLabel)).toEqual(['No deposit', '1 month’s deposit', '2 months’ deposit']);
  });

  it('shows the rates and the minimum', () => {
    expect(ratesLabel({ electricityRate: 700, waterRate: 2000 })).toBe('Electricity ฿7/kWh · water ฿20/m³');
    expect(ratesLabel({ electricityRate: 650, waterRate: 1800 })).toBe('Electricity ฿6.50/kWh · water ฿18/m³');
    expect(minimumLabel({ minMonths: 3 })).toBe('3 months minimum');
  });

  it('shortens prices for map pins', () => {
    expect(shortTHB(1_800_000)).toBe('฿18k');
    expect(shortTHB(1_450_000)).toBe('฿14.5k');
    expect(shortTHB(95_000)).toBe('฿950');
  });
});
