import { describe, expect, it } from 'vitest';
import { replyTimeFrom } from './reply-time';

describe('replyTimeFrom', () => {
  it('names the middle wait', () => {
    expect(replyTimeFrom(3, 3600)).toBe('hour');
    expect(replyTimeFrom(3, 3601)).toBe('few_hours');
    expect(replyTimeFrom(10, 6 * 3600)).toBe('few_hours');
    expect(replyTimeFrom(10, 24 * 3600)).toBe('day');
  });

  it('says nothing about slow hosts or too few answers', () => {
    expect(replyTimeFrom(10, 24 * 3600 + 1)).toBeNull();
    expect(replyTimeFrom(2, 60)).toBeNull();
    expect(replyTimeFrom(0, null)).toBeNull();
  });
});
