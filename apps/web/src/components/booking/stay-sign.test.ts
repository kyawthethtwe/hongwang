import { describe, expect, it } from 'vitest';
import { signFor } from './stay-sign';

describe('signFor', () => {
  it('is free when nothing stops the booking', () => expect(signFor([])).toBe(true));
  it('is booked when a night is taken, whatever else is wrong', () => expect(signFor(['min_nights', 'unavailable'])).toBe(false));
  it('says nothing when only another rule is broken', () => expect(signFor(['min_nights'])).toBeNull());
});
