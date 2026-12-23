import { describe, expect, it } from 'vitest';
import { priceDrop } from './price-drops';

describe('priceDrop', () => {
  it('counts drops of 5% or more', () => {
    expect(priceDrop(120_000, 108_000)).toBe(12_000);
    expect(priceDrop(120_000, 114_000)).toBe(6_000);
  });

  it('ignores smaller drops, rises and no change', () => {
    expect(priceDrop(120_000, 114_100)).toBeNull();
    expect(priceDrop(120_000, 120_000)).toBeNull();
    expect(priceDrop(120_000, 150_000)).toBeNull();
  });
});
