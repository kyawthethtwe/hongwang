import { decodeCursor, encodeCursor, messageRowToDto, visibleBody } from './messages-sql';

describe('message cursor', () => {
  it('round-trips the last message of a page', () => {
    const m = { createdAt: new Date('2026-12-01T03:00:00.123Z'), id: '0b8a8f0e-5c2e-4c51-9d55-2f0a4a7b6c11' };
    expect(decodeCursor(encodeCursor(m))).toEqual(m);
  });

  it.each([undefined, '', 'not-base64!', Buffer.from('2026-12-01T03:00:00Z|nope').toString('base64url'), Buffer.from('soon|0b8a8f0e-5c2e-4c51-9d55-2f0a4a7b6c11').toString('base64url')])(
    'ignores %p',
    (c) => expect(decodeCursor(c)).toBeNull(),
  );
});

describe('what a viewer reads', () => {
  const row = {
    id: 'm1',
    threadId: 't1',
    senderId: 'guest',
    body: 'Call 081 234 5678',
    bodyMasked: 'Call [hidden]',
    hasMaskedContact: true,
    createdAt: new Date('2026-12-01T03:00:00.000Z'),
  };

  it('is the masked copy until unlocked, for sender and recipient alike', () => {
    expect(messageRowToDto(row, 'guest', false)).toMatchObject({ body: 'Call [hidden]', mine: true, masked: true });
    expect(messageRowToDto(row, 'host', false)).toMatchObject({ body: 'Call [hidden]', mine: false, masked: true });
    expect(messageRowToDto(row, 'host', true)).toMatchObject({ body: 'Call 081 234 5678', masked: false });
    expect(visibleBody(row, true)).toBe('Call 081 234 5678');
  });
});
