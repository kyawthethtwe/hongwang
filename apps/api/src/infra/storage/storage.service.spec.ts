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
