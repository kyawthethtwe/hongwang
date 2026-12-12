import { decryptField, encryptField } from './crypto';

const KEY = 'test-payout-encryption-key-0123456789abcdef';

describe('field encryption', () => {
  it('round-trips and never repeats a ciphertext', () => {
    const a = encryptField('1234567890', KEY);
    expect(a).toMatch(/^v1\./);
    expect(a).not.toContain('1234567890');
    expect(encryptField('1234567890', KEY)).not.toBe(a);
    expect(decryptField(a, KEY)).toBe('1234567890');
  });

  it('refuses another key and a tampered value', () => {
    const a = encryptField('1234567890', KEY);
    expect(() => decryptField(a, `${KEY}x`)).toThrow();
    const parts = a.split('.');
    parts[3] = Buffer.from('0000000000').toString('base64url');
    expect(() => decryptField(parts.join('.'), KEY)).toThrow();
  });
});
