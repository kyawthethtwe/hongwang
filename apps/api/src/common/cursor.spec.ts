import { decodeTimeCursor, encodeTimeCursor } from './cursor';

describe('time cursor', () => {
  it('round-trips the last row of a page', () => {
    const at = new Date('2026-12-01T03:00:00.123Z');
    const id = '0b8a8f0e-5c2e-4c51-9d55-2f0a4a7b6c11';
    expect(decodeTimeCursor(encodeTimeCursor(at, id))).toEqual({ at, id });
  });

  it.each([undefined, '', 'not-base64!', Buffer.from('2026-12-01T03:00:00Z|nope').toString('base64url'), Buffer.from('soon|0b8a8f0e-5c2e-4c51-9d55-2f0a4a7b6c11').toString('base64url')])(
    'ignores %p',
    (c) => expect(decodeTimeCursor(c)).toBeNull(),
  );
});
