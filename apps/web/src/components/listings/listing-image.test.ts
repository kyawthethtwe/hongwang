import { describe, expect, it } from 'vitest';
import { isOptimizable } from './listing-image';

describe('isOptimizable', () => {
  const hosts = 'demo.supabase.co photos.example.com';

  it('resizes photos from the storage the site was built with', () => {
    expect(isOptimizable('https://demo.supabase.co/storage/v1/object/public/photos/a.jpg', hosts)).toBe(true);
    expect(isOptimizable('https://photos.example.com/a.jpg', hosts)).toBe(true);
    expect(isOptimizable('https://other.supabase.co/a.jpg', hosts)).toBe(false);
    expect(isOptimizable('http://photos.example.com/a.jpg', hosts)).toBe(false);
  });

  it('resizes local uploads without any storage host', () => {
    expect(isOptimizable('http://localhost:4000/uploads/listings/a.jpg', '')).toBe(true);
    expect(isOptimizable('https://photos.example.com/a.jpg', '')).toBe(false);
    expect(isOptimizable('not a url', '')).toBe(false);
  });
});
