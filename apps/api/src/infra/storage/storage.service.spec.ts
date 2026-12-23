import type { Env } from '../../config/env';
import { StorageService } from './storage.service';

const storage = new StorageService({ STORAGE_DRIVER: 'local', JWT_ACCESS_SECRET: 'unit-test-secret-0123456789abcdef', API_PUBLIC_URL: 'http://api.test' } as Env);

describe('StorageService private links (local)', () => {
  const read = async (downloadAs?: string) => {
    const q = new URL(await storage.privateReadUrl('receipts/p1/paid.pdf', downloadAs)).searchParams;
    return { key: q.get('key')!, exp: Number(q.get('exp')), sig: q.get('sig')!, as: q.get('as') ?? undefined };
  };

  it('signs the file name with the key, so neither can be changed', async () => {
    const l = await read('hongwang-receipt-BK-7F3K2Q-1.pdf');
    expect(storage.verifyLocalRead(l.key, l.exp, l.sig, l.as)).toBe(true);
    expect(storage.verifyLocalRead(l.key, l.exp, l.sig, 'other.pdf')).toBe(false);
    expect(storage.verifyLocalRead(l.key, l.exp, l.sig)).toBe(false);
    expect(storage.verifyLocalRead('receipts/p2/paid.pdf', l.exp, l.sig, l.as)).toBe(false);
  });

  it('works without a file name, and expires', async () => {
    const l = await read();
    expect(l.as).toBeUndefined();
    expect(storage.verifyLocalRead(l.key, l.exp, l.sig)).toBe(true);
    expect(storage.verifyLocalRead(l.key, Math.floor(Date.now() / 1000) - 1, l.sig)).toBe(false);
  });
});

describe('StorageService uploads (s3)', () => {
  it('signs an upload the browser can send: no checksum of a body the server has not seen', async () => {
    const s3 = new StorageService({
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'https://demo.supabase.co/storage/v1/s3',
      S3_REGION: 'ap-southeast-1',
      S3_BUCKET: 'photos',
      S3_PRIVATE_BUCKET: 'private',
      S3_ACCESS_KEY_ID: 'key-id',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_PUBLIC_URL: 'https://demo.supabase.co/storage/v1/object/public/photos',
    } as Env);
    const target = await s3.createUploadTarget('listings/a/b.jpg', 'image/jpeg', 1000);
    expect(target.uploadUrl).toMatch(/^https:\/\/demo\.supabase\.co\/storage\/v1\/s3\/photos\/listings\/a\/b\.jpg\?/);
    expect(target.uploadUrl.toLowerCase()).not.toContain('checksum');
    expect(target.publicUrl).toBe('https://demo.supabase.co/storage/v1/object/public/photos/listings/a/b.jpg');
  });
});
