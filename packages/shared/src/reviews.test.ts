import { describe, expect, it } from 'vitest';
import { reviewCategoriesFor, reviewClosesAt, reviewLastDay } from './reviews';

describe('review window', () => {
  it('runs 14 days after check-out and closes at midnight Bangkok time', () => {
    expect(reviewLastDay('2026-12-01')).toBe('2026-12-15');
    expect(reviewClosesAt('2026-12-01').toISOString()).toBe('2026-12-15T17:00:00.000Z');
  });

  it('asks guests about the stay and hosts about the guest', () => {
    expect(reviewCategoriesFor('guest')).toContain('location');
    expect(reviewCategoriesFor('host')).toEqual(['cleanliness', 'communication', 'house_rules']);
  });
});
